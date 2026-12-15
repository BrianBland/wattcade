import type { OutfitLook, WearLook, WearSlot } from '../types';
import { fillCells, Px, type Cells } from './pixels';
import { circle, line, oval, poly, rect, ring, shade, SKIN, TAU, type G, type P } from './prims';

type WearValue = OutfitLook[keyof OutfitLook];
const CONCEPTS: Record<string, WearLook> = {
  club: { kind: 'shorts', base: '#243857', ink: '#e7eee6', pattern: 'stripe' },
  aurora: { kind: 'tights', base: '#164d58', ink: '#5cedcf', pattern: 'chevron' },
  disco: { kind: 'flares', base: '#ac287d', ink: '#ffcf58', accent: '#f778bc' },
  road: { kind: 'road', base: '#f3f1df', ink: '#5a92a5', accent: '#344a62' },
  winged: { kind: 'winged', base: '#327e88', ink: '#fff0b4', accent: '#f7cb60' },
  ducks: { kind: 'ducks', base: '#ffce3d', ink: '#f7852d', accent: '#263241' },
  shades: { kind: 'shades', base: '#202938', ink: '#6cabb9' },
  visor: { kind: 'visor', base: '#e44da5', ink: '#80f4e7', accent: '#923867' },
  stars: { kind: 'stars', base: '#ffcf48', ink: '#2b7f9e' },
  mitts: { kind: 'mitts', base: '#f0eee0', ink: '#487786' },
  gauntlets: { kind: 'charged', base: '#7a8b9e', ink: '#4de3bf', accent: '#cedbdc' },
  claws: { kind: 'claws', base: '#dd493d', ink: '#ff8a63', accent: '#983938' },
  musette: { kind: 'musette', base: '#435d54', ink: '#91a38a', accent: '#ead7a5' },
  courier: { kind: 'courier', base: '#b94e2f', ink: '#ed9452', accent: '#f5cb8a' },
  rocket: { kind: 'rocket', base: '#dee3d9', ink: '#df5942', accent: '#46677a' },
};
export const resolveWear = (value: WearValue): WearLook | undefined => typeof value === 'string' ? CONCEPTS[value] : value;
const inactive = (w?: WearLook) => !w || w.kind === 'none';
const fullLeg = new Set(['tights', 'trousers', 'waders', 'dungarees', 'chaps', 'fireproof', 'space', 'pajamas', 'flares']);
export function bottomColors(value: OutfitLook['bottoms']) {
  const w = resolveWear(value); if (inactive(w)) return undefined;
  return { thigh: w!.kind === 'censor' ? SKIN : w!.base, shin: fullLeg.has(w!.kind) ? w!.base : null };
}
export function bottomLength(value: OutfitLook['bottoms']): number {
  const kind = resolveWear(value)?.kind;
  return kind === 'hotpants' || kind === 'fur' ? .3 : kind === 'tutu' || kind === 'censor' ? .2 : kind === 'cargo' || kind === 'steel' ? .75 : .55;
}
function segment(g: G, a: P, b: P, draw: (length: number) => void) {
  g.save(); g.translate(...a); g.rotate(Math.atan2(b[1] - a[1], b[0] - a[0]));
  draw(Math.hypot(b[0] - a[0], b[1] - a[1])); g.restore();
}
function star(g: G, color: string, x: number, y: number, radius: number) {
  poly(g, color, ...Array.from({ length: 10 }, (_, i): P => {
    const a = i * Math.PI / 5 - Math.PI / 2, r = radius * (i % 2 ? .48 : 1);
    return [x + Math.cos(a) * r, y + Math.sin(a) * r];
  }));
}
export function drawBottomDetail(g: G, value: OutfitLook['bottoms'], hip: P, knee: P, foot: P, near: boolean, t = 0) {
  const w = resolveWear(value); if (inactive(w)) return;
  const { kind, base, ink, accent = ink, pattern } = w!;
  const col = (c: string) => near ? c : shade(c, .65);
  segment(g, hip, knee, l => {
    const end = fullLeg.has(kind) ? l : l * bottomLength(value);
    if (pattern === 'stripe' || kind === 'bib') rect(g, col(ink), Math.max(.4, end - .7), -1.65, .65, 3.3);
    if (pattern === 'spots') for (let i = 0; i < 3; i++) ring(g, col(ink), .45, .7 + i * .6, (i % 2 ? .7 : -.6), .35);
    if (pattern === 'eq') for (let i = 0; i < 3; i++) rect(g, col(ink), .4, -1.2 + i * .85, .6 + Math.abs(Math.sin(t * 3 + i)) * 1.2, .5);
    if (kind === 'steel') { rect(g, col(ink), .5, -1.4, end - 1, .6); for (const v of [-1.1, 1.1]) circle(g, col(accent), end - .8, v, .3); }
    if (kind === 'fur') for (let i = 0; i < 4; i++) poly(g, col(ink), [end - .4, -1.8 + i], [end + .8, -1.5 + i], [end - .4, -.9 + i]);
    if (kind === 'cargo' || pattern === 'patch') { rect(g, col(ink), end * .35, -.9, 1.8, 1.7); rect(g, col(accent), end * .35, -.9, 1.8, .5); }
    if (kind === 'chaps') rect(g, col(ink), .7, -.6, end - 1, 1.2);
    if (kind === 'space') { rect(g, col(ink), l - 1, -1.5, 1, 3); rect(g, col(accent), l - .7, -.6, .5, 1.2); }
    if (kind === 'fireproof') rect(g, col(accent), l - 1.7, -1.5, 1.7, 3);
    if (pattern === 'bones') { line(g, col(ink), .8, [.8, 0], [l - .6, 0]); for (const u of [.7, l - .6]) for (const v of [-.4,.4]) circle(g, col(ink), u, v, .5); }
  });
  segment(g, knee, foot, l => {
    if (pattern === 'chevron') poly(g, col(ink), [l * .3, -1], [l * .5, 0], [l * .3, 1], [l * .55, 1], [l * .8, 0], [l * .55, -1]);
    if (pattern === 'bones') { line(g, col(ink), .65, [.6, -.4], [l - .6, -.4]); line(g, col(ink), .65, [.6, .5], [l - .6, .5]); }
    if (kind === 'pajamas') { rect(g, col(ink), .5, -.8, l - .5, .4); circle(g, '#f6eedb', l * .55, .6, .35); }
    if (kind === 'waders') { rect(g, col(ink), l * .25, -1.25, l * .7, 2.5); rect(g, col(accent), l - 1, -1.4, 1, 2.8); }
    if (kind === 'flares') {
      poly(g, col(base), [0, -1.2], [l, -2.7], [l, 2.7], [0, 1.2]);
      poly(g, col(accent), [1, -.4], [l - .7, -1.5], [l - .7, -.5], [1, .3]); rect(g, col(ink), l - .7, -2.6, .7, 5.2);
    }
  });
}
/** Skirts and the featureless bare pelvis span both legs and stay anchored to the hips. */
export function drawHipWear(g: G, value: OutfitLook['bottoms'], hip: P, t: number) {
  const w = resolveWear(value); if (inactive(w)) return;
  const { kind, base, ink, accent = ink } = w!;
  g.save(); g.translate(...hip);
  if (kind === 'tutu') {
    const flutter = Math.sin(t * 5) * .35;
    poly(g, base, [-2, -1], [1.8, -.7], [6.4, 2.1 + flutter], [4, 3.1], [0, 2.5], [-4.9, 3], [-6.2, 1.9 - flutter]);
    for (let i = -2; i <= 2; i++) line(g, i % 2 ? ink : accent, .6, [i * .7, -.3], [i * 2.1, 2.6]);
    rect(g, ink, -2.1, -.9, 4.4, .7);
  }
  if (kind === 'censor') {
    // The censor is a later scene effect; only the unclothed cartoon body goes here.
    oval(g, SKIN, 0, .5, 2.1, 1.8);
  }
  if (kind === 'bib' || kind === 'dungarees') { rect(g, base, -.5, -2.6, 2.8, 3.3); rect(g, ink, .1, -2.2, 1.5, .9); }
  g.restore();
}

export function drawFootwear(g: G, value: OutfitLook['footwear'], foot: P, near: boolean, t = 0) {
  const w = resolveWear(value); if (inactive(w)) return;
  const { kind, base, ink, accent = '#344a42' } = w!;
  g.save(); g.translate(...foot);
  const col = (c: string) => near ? c : shade(c, .68);
  if (kind === 'ducks') {
    poly(g, col(base), [-1.7, -.9], [.6, -1.8], [2.3, -1.5], [2.8, -.6], [2.6, 1], [-1.7, 1]);
    rect(g, col(ink), 2, -.3, 1.6, .9); rect(g, col(accent), 1.3, -1.2, .5, .5);
    poly(g, col('#efb027'), [-1, -.4], [.3, -.7], [.8, .4], [-.8, .6]);
  } else {
    const tall = !['road','sandals','spikes','flames'].includes(kind), h = ['wellies','pirate','warmers','socks'].includes(kind) ? 4 : tall ? 2.8 : 1.1;
    poly(g, col(kind === 'sandals' ? SKIN : base), [-1.3, -h], [.6, -h], [.8, -.8], [2, -.3], [2, .8], [-1.4, .8]);
    rect(g, col(accent), -1.4, .6, 3.4, .5);
    if (kind !== 'sandals') rect(g, col(ink), -.5, -.8, .65, 1.2);
    if (kind === 'sandals') { rect(g, col(base), -1.3, -1.4, .8, 1.8); rect(g, col(base), .7, -.6, .6, 1.3); }
    if (['socks','warmers'].includes(kind)) for (let y = -h + .4; y < -1; y += 1) rect(g, col(ink), -1.3, y, 2, .45);
    if (['work','combat','hightops','pirate'].includes(kind)) for (let y = -h + .4; y < -.5; y += .7) rect(g, col(ink), -.2, y, .8, .35);
    if (kind === 'pirate') { rect(g, col(ink), -1.7, -h, 2.7, .7); rect(g, col(ink), -.4, -1.7, 1, .9); rect(g, col(base), -.1, -1.4, .4, .3); }
    if (kind === 'winged' || kind === 'wind') poly(g, col(ink), [-.5, -1], [-3.4, -3], [-2.7, -.9], [-2, -1.3], [-1.7, -.3]);
    if (kind === 'clockwork') { ring(g, col(ink), .5, -1, -2.5, 1); line(g, col(accent), .45, [-1,-2.5], [-2.5,-3.4]); circle(g,col(ink),-2.6,-3.4,.55); }
    if (kind === 'launch') poly(g, col(ink), [-1, -2.6], [.3,-2.1], [-1,-1.6], [-.5,-1.6], [.8,-2.1], [-.5,-2.6]);
    if (kind === 'spikes') for (let x = -1; x <= 2; x++) poly(g, col(ink), [x,.8], [x+.4,1.5], [x+.7,.8]);
    if (kind === 'flames') for (let i = 0; i < 3; i++) poly(g, col(i % 2 ? accent : ink), [-1.1,-.6+i*.5], [-3.4-Math.sin(t*8+i)*.5,-1+i*.5], [-1.1,.1+i*.5]);
    if (kind === 'rubber') { rect(g, col(ink), -1.4,-2.7,2.2,.7); rect(g,col(ink),.8,-.5,1,.6); }
  }
  g.restore();
}
export function drawEyewear(g: G, value: OutfitLook['eyewear']) {
  const w = resolveWear(value); if (inactive(w)) return;
  const { kind, base, ink, accent = ink } = w!;
  if (kind === 'bubble') {
    g.save(); g.fillStyle = '#c9f3ff30'; g.strokeStyle = ink; g.lineWidth = .6; g.beginPath(); g.arc(0,0,5,0,TAU);g.fill();g.stroke();
    rect(g,accent,-3,4.2,6,.9);rect(g,'#ffffffaa',2,-3.3,1.1,1.3);g.restore();return;
  }
  if (kind === 'stars') {
    line(g, base, .65, [-2.5,-.8],[3,-.8]);star(g,base,2,-.6,2.6);star(g,ink,2,-.6,1.15);star(g,base,-.9,-.9,1.4);circle(g,ink,-.9,-.9,.45);return;
  }
  if (kind === 'stopwatch') { // Full Send bullet time: dark wraparounds with a stopwatch over the leading eye
    line(g, base, .6, [-2.7,-1.2],[2.8,-1.2]); poly(g,base,[-.4,-1.6],[3.3,-1.6],[3.5,-.4],[2.7,.6],[-.2,.4]);
    rect(g,'#2a2f40',1.6,-3.6,.8,.7); rect(g,'#2a2f40',2.7,-3.2,.6,.5); // crown + lap button
    circle(g,'#c6ccd6',2,-.9,1.9); circle(g,'#f5f2d6',2,-.9,1.4);
    for(let i=0;i<4;i++){const a=i*TAU/4;rect(g,ink,2+Math.cos(a)*1.1-.15,-.9+Math.sin(a)*1.1-.15,.3,.3);}
    line(g,accent,.35,[2,-.9],[2.8,-1.9]); line(g,ink,.3,[2,-.9],[2,-.1]); circle(g,ink,2,-.9,.3);
    return;
  }
  if (kind === 'monocle' || kind === 'runes') {
    ring(g,base,.6,1.7,-.5,1.5);circle(g,ink,1.7,-.5,.9);line(g,accent,.35,[1.5,1],[.5,3.7]);
    if(kind==='runes'){star(g,accent,3,-1.9,.7);rect(g,base,-1.1,-1.4,1.3,1.7);}return;
  }
  line(g, base, .6, [-2.7,-1.2],[2.8,-1.2]);
  if (['goggles','welding','aviator'].includes(kind)) {
    oval(g,base,.8,-.5,2.1,1.4);oval(g,ink,1.5,-.5,1.4,.9);rect(g,accent,-1.1,-1,1,1.3);rect(g,'#f5f2d6',1,-1,.5,.4);
  } else {
    poly(g,base,[0,-1.6],[3.3,-1.6],[3.5,-.4],[2.7,.7],[.3,.4]);
    if (kind !== 'mask') poly(g,ink,[.5,-1.1],[2.9,-1.1],[1.3,.1],[.5,.1]);
    if(kind==='mask')star(g,accent,1.5,-.5,.7);
    if(kind==='reticle'){ring(g,accent,.35,2,-.4,.65);line(g,accent,.3,[2,-1.3],[2,.5]);}
    if(kind==='shades')rect(g,base,.2,.1,3,.5);
    if(kind==='ski')rect(g,accent,-2.3,-1.4,1.7,.8);
  }
}

// ---- Salmon Katana (Spin-Fu): a greatsalmon worn as a sword, tail-wrapped hilt over the shoulder, head down at the hip.
// Pixel idiom (Art Lab r3o2): 0.5-unit cells, flat tones, one-cell ink; rasterised once per pose and cached.
const FISH_INK = '#15151c', FISH_ROPE_DK = '#7a5429', FISH_ICE = '#d6f3ff', FISH_RIM = '#86c9ea';
const fishHash = (i: number, j: number) => { const v = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return v - Math.floor(v); };
interface FishCache { cells: Cells; spots: Array<[number, number]> }
const fishCache = new Map<string, FishCache>();
function bakeSalmon(back: string, crust: string, rope: string, hip: P, sh: P): FishCache {
  const p = new Px(), tail: P = [sh[0] - 2.4, sh[1] - 10.2], nose: P = [hip[0] - 6.4, hip[1] + 1.8], ry = 3;
  const dx = nose[0] - tail[0], dy = nose[1] - tail[1], L = Math.hypot(dx, dy), d: P = [dx / L, dy / L];
  let n: P = [-d[1], d[0]]; if (n[0] * -1 + n[1] * -0.3 < 0) n = [-n[0], -n[1]]; // the back faces away from the rider
  const world = (u: number, v: number): P => [tail[0] + d[0] * L * u + n[0] * v, tail[1] + d[1] * L * u + n[1] * v];
  const half = (u: number) => u < 0.16 ? 0 : u < 0.3 ? 0.8 : u < 0.55 ? 0.5 + (ry - 0.5) * Math.sin(((u - 0.16) / 0.39) * Math.PI / 2) : u > 1 ? 0 : ry * Math.pow(1 - Math.pow((u - 0.55) / 0.45, 2.2), 0.5);
  const mid = '#ff8f6b', belly = '#ffe3d2', fin = '#ff6a50', gill = '#b83a2c', speck = '#ffffff';
  const frost = new Set<number>();
  const ext = ry + 2, i0 = Math.floor((Math.min(tail[0], nose[0]) - ext) * 2), i1 = Math.ceil((Math.max(tail[0], nose[0]) + ext) * 2);
  const j0 = Math.floor((Math.min(tail[1], nose[1]) - ext) * 2), j1 = Math.ceil((Math.max(tail[1], nose[1]) + ext) * 2);
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const rx = (i + 0.5) / 2 - tail[0], rY = (j + 0.5) / 2 - tail[1], u = (rx * d[0] + rY * d[1]) / L, v = rx * n[0] + rY * n[1];
    if (u >= 0 && u < 0.16) { // forked tail fin, under the rope
      const fw = ry * 1.05 * (1 - u / 0.16) + 0.4, notch = u < 0.08 && Math.abs(v) < ry * 0.45 * (1 - u / 0.08);
      if (Math.abs(v) <= fw && !notch) p.set(i, j, fin);
      continue;
    }
    const h = half(u); if (h <= 0 || Math.abs(v) > h) continue;
    const vn = v / h;
    if (u < 0.3) { p.set(i, j, Math.floor(u * L * 2.5) % 2 ? FISH_ROPE_DK : rope); continue; } // tsuka-ito wrap bands
    let col = vn > 0.35 ? back : vn < -0.3 ? belly : mid;
    if (Math.abs(u - 0.76) * L < 0.3 && Math.abs(vn) < 0.85) col = gill;
    else if (u > 0.2 && u < 0.83) { // frost crust sits ON the body, heaviest on the back and the head end
      const blob = 0.8 * fishHash(Math.floor(i / 3), Math.floor(j / 3)) + 0.2 * fishHash(i, j);
      if (blob + 0.55 * (vn * 0.5 + 0.5) + 0.35 * u > 1.3) { col = fishHash(i + 3, j) > 0.93 ? speck : crust; frost.add(i * 4096 + j); }
    }
    p.set(i, j, col);
  }
  for (const k of frost) { // a darker rim where the crust meets bare fish
    const i = Math.floor(k / 4096), j = k - i * 4096;
    if ([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => !frost.has((i + a) * 4096 + j + b) && p.has(i + a, j + b))) p.set(i, j, FISH_RIM);
  }
  for (let s = -(ry + 1.1); s <= ry + 1.1; s += 0.25) for (const du of [0, 0.25]) { // ice tsuba at the top of the grip
    const q = world(0.31 + du / L, s); p.set(Math.floor(q[0] * 2), Math.floor(q[1] * 2), Math.abs(s) > ry + 0.5 ? FISH_RIM : '#38e8ff');
  }
  const e = world(0.88, half(0.88) * 0.3), ei = Math.floor(e[0] * 2), ej = Math.floor(e[1] * 2); // X eye (knocked out) and a flat mouth
  for (const [a, b] of [[-1, -1], [1, 1], [0, 0], [-1, 1], [1, -1]]) p.set(ei + a, ej + b, FISH_INK);
  const m = world(0.975, -half(0.975) * 0.2); p.set(Math.floor(m[0] * 2), Math.floor(m[1] * 2), FISH_INK);
  { // three icicles hang straight down off the head end; kept short and clear of the rear wheel
    const cands: P[] = [];
    for (let k = 0; k <= 12; k++) { const u = 0.62 + k * 0.03, h = half(u); for (const s of [-1, 1]) cands.push(world(u, s * h * 0.92)); }
    cands.push(world(0.995, 0)); cands.sort((a, b) => b[1] - a[1]);
    const picked: P[] = [];
    for (const c of cands) if (picked.length < 3 && picked.every((q) => Math.abs(q[0] - c[0]) > 1.1)) picked.push(c);
    picked.forEach(([x, y], k) => {
      const len = FISH_ICICLE[k] ?? 1.6, ci = Math.floor(x * 2), cj = Math.floor(y * 2) - 1;
      p.tri([ci - 1, cj], [ci + 2, cj], [ci + 0.5, cj + len * 2], '#d8f6ff');
      for (let r = 0; r < len * 2 - 2; r++) p.set(ci, cj + r, r < 1 ? '#d8f6ff' : '#ffffff');
    });
  }
  p.outline(FISH_INK);
  const spots = [...frost].filter((k) => fishHash(k, 1) > 0.9).slice(0, 3).map((k): [number, number] => { const i = Math.floor(k / 4096); return [i, k - i * 4096]; });
  return { cells: p.bake(), spots };
}
const FISH_ICICLE = [2.2, 1.3, 1.8]; // units; r3o2 had 3.2/3.0/2.2 and brushed the rear wheel
function drawSalmonKatana(g: G, back: string, crust: string, rope: string, hip: P, sh: P, t: number) {
  const key = `${back}${crust}${rope}${hip}${sh}`;
  let f = fishCache.get(key);
  if (!f) { if (fishCache.size > 48) fishCache.clear(); f = bakeSalmon(back, crust, rope, hip, sh); fishCache.set(key, f); }
  fillCells(g, f.cells);
  g.fillStyle = '#ffffff'; // crisp on/off twinkles over the crust
  f.spots.forEach(([i, j], s) => {
    if (Math.sin(t * 4.5 + s * 2.1) < 0.35) return;
    g.fillRect(i / 2, j / 2, 0.5, 0.5);
    for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) g.fillRect((i + a) / 2, (j + b) / 2, 0.5, 0.5);
  });
}

export function drawBack(g: G, value: OutfitLook['back'], hip: P, shoulder: P, t: number, speed: number) {
  const w = resolveWear(value); if (inactive(w)) return;
  const { kind, base, ink, accent = ink } = w!;
  if (kind === 'cape' || kind === 'scarf') {
    const wave = Math.sin(t*7)*.8, length = kind === 'cape' ? 13 : 15;
    poly(g,base,shoulder,[shoulder[0]-length,shoulder[1]+2+wave],[shoulder[0]-length+1,shoulder[1]+(kind==='cape'?10:4)+wave],[shoulder[0]-2,shoulder[1]+5]);
    line(g,ink,.7,[shoulder[0]-2,shoulder[1]+3],[shoulder[0]-length+2,shoulder[1]+4+wave]);return;
  }
  if (kind === 'katana') { drawSalmonKatana(g, base, ink, accent, hip, shoulder, t); return; }
  if (kind === 'jetwings') { drawJetWings(g, base, ink, accent, hip, shoulder, t, speed); return; }
  g.save();g.translate(...hip);g.rotate(Math.atan2(shoulder[1]-hip[1],shoulder[0]-hip[0]));
  if (kind === 'dyson') {
    ring(g,accent,.6,5,-6,5.8);
    for(let i=0;i<4;i++){const a=t*.3+i*TAU/4;const x=5+Math.cos(a)*5.8,y=-6+Math.sin(a)*5.8;rect(g,base,x-1.5,y-.9,3,1.8);line(g,ink,.3,[x-1.2,y],[x+1.2,y]);}
    circle(g,ink,5,-6,1.2);
  } else if (kind === 'lifebuoy') {
    ring(g,base,2.2,4,-5,3.4);for(let i=0;i<4;i++){const a=i*TAU/4;line(g,ink,1.4,[4+Math.cos(a)*2.5,-5+Math.sin(a)*2.5],[4+Math.cos(a)*4.2,-5+Math.sin(a)*4.2]);}
  } else if (kind === 'rocket' || kind === 'tanks' || kind === 'flamer') {
    for(const v of [-4.5,-7.8]){
      poly(g,base,[1.8,v-1.1],[6,v-1.1],[7.7,v],[6,v+1.1],[1.8,v+1.1]);rect(g,ink,2.4,v-1.1,1,2.2);rect(g,accent,1,v-.8,1,1.6);
      if(kind==='rocket'&&speed>.6){const flicker=Math.sin(t*19+v)*.8;poly(g,'#f47935',[1,v-.8],[-3.5-flicker,v],[1,v+.8]);poly(g,'#ffe68c',[1,v-.4],[-1.8-flicker,v],[1,v+.4]);}
    }
    line(g,accent,1.2,[3.8,-7.5],[5.5,-1]);
    if(kind==='flamer'){line(g,ink,.7,[2,-7],[0,-9],[-2,-5]);circle(g,ink,6,-6,1);}
    if(kind==='tanks')line(g,accent,.8,[7,-6],[9,-3],[7,0]);
  } else if (kind === 'arsenal') {
    poly(g,base,[1,-2],[7,-2],[7,-5],[1,-5]);line(g,ink,1.1,[0,-7],[9,-3]);line(g,accent,.8,[0,-2],[9,-7]);
    poly(g,ink,[9,-3],[11,-2],[10,-4]);ring(g,accent,.7,5,-7,4);rect(g,base,0,-8,2,3);
  } else {
    const small=kind==='musette';
    poly(g,base,[.5,-1.7],[small?4.5:7.8,-1.7],[small?4.7:8.4,small?-5:-6.7],[1.2,small?-5.3:-7],[.2,-5]);
    rect(g,ink,1,-5.4,small?3.4:5.7,1.2);line(g,accent,.7,[2,-4.3],[7.3,-1]);
    switch(kind){
      case 'musette':rect(g,accent,2,-4,.8,.9);break;
      case 'courier':rect(g,accent,2,-6.9,5.4,1.3);rect(g,'#4e3d38',3,-6.4,.8,4.3);rect(g,accent,2.7,-3.9,1.4,.8);break;
      case 'popcorn':for(let i=0;i<3;i++)rect(g,ink,1+i*2,-6,1,4.5);for(let i=0;i<5;i++)circle(g,accent,3+i,-7-(i%2)*.6,.9);break;
      case 'bread':for(let i=0;i<3;i++){line(g,ink,1.5,[3+i*1.6,-5],[6+i*.8,-9]);line(g,accent,.3,[4+i,-7],[5+i,-6.7]);}break;
      case 'speaker':circle(g,accent,4,-4.8,2.1);circle(g,base,4,-4.8,1.4);circle(g,ink,4,-4.8,.55);rect(g,ink,1.4,-2.7,5,.5);break;
      case 'coil':for(let i=0;i<4;i++)ring(g,ink,.7,2+i*1.3,-5.3,2.1);circle(g,accent,4,-5,1);break;
      case 'hydration':line(g,ink,.7,[7,-5],[9,-3],[8,0]);rect(g,accent,2,-4,2,1);break;
      case 'chute':for(let i=0;i<3;i++)line(g,accent,.5,[1+i*2,-6],[1+i*2,-2.4]);line(g,ink,.7,[2,-6],[6,-2.5]);break;
    }
  }
  g.restore();
}
export function drawGloves(g: G, value: OutfitLook['gloves'], elbow: P, hand: P) {
  const w = resolveWear(value); if (inactive(w)) return;
  const { kind, base, ink, accent = ink } = w!;
  segment(g,elbow,hand,l=>{
    if(kind==='wheel'){ // Full Send flip mitts: each fist is a little spoked wheel
      rect(g,base,l-1.8,-1,2.4,2);rect(g,ink,l-1.8,-1.1,.6,2.2);
      circle(g,'#15151c',l+1.4,0,1.9);circle(g,'#c6ccd6',l+1.4,0,1.35);circle(g,base,l+1.4,0,1.05);
      for(let i=0;i<3;i++){const a=i*Math.PI/3+.4;line(g,'#c6ccd6',.22,[l+1.4-Math.cos(a)*1,-Math.sin(a)*1],[l+1.4+Math.cos(a)*1,Math.sin(a)*1]);}
      circle(g,accent,l+1.4,0,.42);return;
    }
    if(kind==='claws'){
      poly(g,base,[l-2,-1],[l,-2.3],[l+2.9,-2.1],[l+3.5,-.8],[l+.7,-.4],[l+3.1,.7],[l+2.2,2.1],[l,2.1],[l-1.7,1.1]);
      poly(g,ink,[l-1.3,-.7],[l,-1.7],[l+2.5,-1.6],[l+2.8,-1],[l+.3,-.9]);rect(g,accent,l-2,-1.2,.7,2.4);return;
    }
    const long=kind==='opera'?l:kind==='gauntlets'||kind==='charged'?3.2:1.8;
    rect(g,base,Math.max(0,l-long),-1,kind==='bands'?1.3:long+.8,2);
    rect(g,ink,Math.max(0,l-long),-1.1,.65,2.2);
    if(kind==='fingerless'||kind==='mitts')rect(g,SKIN,l+.4,-.7,.5,1.4);
    if(kind==='charged')for(let i=0;i<3;i++)rect(g,ink,l-2.2+i*.8,-.6,.5,1.2);
    if(kind==='gauntlets'){rect(g,accent,l-2.8,-1.4,.6,2.8);rect(g,ink,l-.5,-1.2,1.5,.5);}
    if(kind==='spikes')for(let i=0;i<3;i++)poly(g,ink,[l-1.4+i*.7,-1],[l-1+i*.7,-2.1],[l-.7+i*.7,-1]);
    if(kind==='wraps')for(let i=0;i<4;i++)line(g,ink,.3,[l-2+i*.7,-1],[l-1.5+i*.7,1]);
    if(kind==='paws'){oval(g,base,l+.4,0,1.5,1.6);circle(g,ink,l+.5,.2,.6);for(let i=0;i<3;i++)circle(g,ink,l+.1+i*.5,-.7,.25);}
    if(kind==='split')rect(g,ink,l-.8,-.1,1.7,1.2);
    if(kind==='work')rect(g,accent,l-.5,-.7,.7,.7);
    if(kind==='flight')line(g,ink,.7,[l-1.3,-.7],[l+.8,-.7]);
  });
}
/** Isolated shelf art shares the same drawers and colors as the worn item. */
export function drawWearItem(g: G, slot: WearSlot, look: WearLook, t: number) {
  if(inactive(look)){
    if(slot==='bottoms'){drawWearItem(g,slot,{...look,kind:'shorts'},t);return;}
    if(slot==='feet'){drawWearItem(g,slot,{...look,kind:'road'},t);return;}
    if(slot==='hands'){oval(g,SKIN,-1,-3,1.5,2);return;}
    rect(g,'#8b9dab',-2,-3,4,.6);return;
  }
  if(slot==='bottoms'){
    const hip:P=[0,-10];
    for(const side of [-1,1]){
      const knee:P=[side*2,-5],foot:P=[side*2,0];
      const colors=bottomColors(look)!;
      if(colors.shin)line(g,colors.shin,2,knee,foot);line(g,colors.thigh,3.2,hip,[hip[0]+(knee[0]-hip[0])*(colors.shin?1:bottomLength(look)),hip[1]+(knee[1]-hip[1])*(colors.shin?1:bottomLength(look))]);
      drawBottomDetail(g,look,hip,knee,foot,true,t);
    }
    drawHipWear(g,look,hip,t);
  } else if(slot==='feet') {drawFootwear(g,look,[-3,0],true,t);drawFootwear(g,look,[3,-1],true,t);}
  else if(slot==='hands'){drawGloves(g,look,[-5,-7],[-3,-2]);drawGloves(g,look,[2,-7],[4,-2]);}
  else if(slot==='eyewear'){g.save();g.translate(-1,-3);g.scale(1.7,1.7);drawEyewear(g,look);g.restore();}
  else drawBack(g,look,[0,1],[0,-7],t,6);
}

/** Full Send jet wings in a three-quarter view (the camera a little above and to the side): the far wing rises up and
 *  back behind the shoulders, the near wing sweeps down and back toward the camera (drawn over the torso by
 *  `drawBackFront`). Both are swept, broad at the root and tapering to a winglet, with a turbojet under each blowing
 *  straight back; flame and wingtip contrails grow with speed. */
const JW = {
  // the far wing mirrors the near one (same sweep, chord and taper), a touch shorter for perspective
  far: { root: [[1.4, -0.4], [-2.8, 0.6]] as P[], tip: [[-8.8, -6.2], [-11, -5.8]] as P[], wl: [-11.4, -8.2] as P, jet: [-5.8, -2.2] as P, s: 0.85 },
  near: { root: [[1.6, 0.4], [-2.8, 1.4]] as P[], tip: [[-9.2, 8.8], [-11.6, 8.4]] as P[], wl: [-11.2, 6.2] as P, jet: [-6.2, 5.6] as P, s: 1.05 },
};
function jetWing(g: G, side: 'far' | 'near', base: string, ink: string, accent: string, hip: P, shoulder: P, t: number, speed: number) {
  const rx = hip[0] + (shoulder[0] - hip[0]) * 0.72 - 0.4, ry = hip[1] + (shoulder[1] - hip[1]) * 0.72;
  const w = JW[side], near = side === 'near', A = (q: P): P => [rx + q[0], ry + q[1]];
  const k = Math.min(1, speed / 9), fl = Math.sin(t * 31 + (near ? 0 : 2)) * 0.4 + Math.sin(t * 17) * 0.3;
  const body = near ? base : shadeHex(base, 0.66);
  const jet = (c: P, s: number) => {
    const [cx, cy] = A(c), f = (1.4 + 9 * k + fl) * s;
    if (speed > 0.6) {
      g.globalAlpha = 0.85; poly(g, '#ff6a1a', [cx - 2.2 * s, cy - 0.85 * s], [cx - 2.2 * s - f, cy], [cx - 2.2 * s, cy + 0.85 * s]);
      poly(g, '#ffd23b', [cx - 2.2 * s, cy - 0.5 * s], [cx - 2.2 * s - f * 0.6, cy], [cx - 2.2 * s, cy + 0.5 * s]);
      poly(g, '#fffbe6', [cx - 2.2 * s, cy - 0.25 * s], [cx - 2.2 * s - f * 0.3, cy], [cx - 2.2 * s, cy + 0.25 * s]);
      g.globalAlpha = 1;
    }
    oval(g, '#3c4256', cx, cy, 2.4 * s, 0.95 * s); oval(g, '#8a92a6', cx + 0.3 * s, cy - 0.35 * s, 1.8 * s, 0.3 * s);
    oval(g, '#15151c', cx + 2.2 * s, cy, 0.35 * s, 0.85 * s); rect(g, '#c6ccd6', cx + 1.7 * s, cy - 0.95 * s, 0.4 * s, 1.9 * s);
    rect(g, '#2a2f40', cx - 2.5 * s, cy - 0.7 * s, 0.5 * s, 1.4 * s);
  };
  if (!near) jet(w.jet, w.s); // the far engine hangs below its wing, so it shows under it
  const outline: P[] = [A(w.root[0]), A(w.tip[0]), A(w.wl), A(w.tip[1]), A(w.root[1])];
  g.strokeStyle = ink; g.lineWidth = 0.7; g.beginPath(); outline.forEach((q, i) => (i ? g.lineTo(...q) : g.moveTo(...q))); g.closePath(); g.stroke();
  poly(g, body, ...outline);
  line(g, near ? '#ffffff' : shadeHex(base, 0.9), 0.6, A(w.root[0]), A(w.tip[0])); // leading edge catches the light
  const lerp = (a: P, b: P, u: number): P => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];
  const e0 = lerp(w.root[0], w.tip[0], 0.62), e1 = lerp(w.root[0], w.tip[0], 0.78), t0 = lerp(w.root[1], w.tip[1], 0.62), t1 = lerp(w.root[1], w.tip[1], 0.78);
  poly(g, near ? accent : shadeHex(accent, 0.66), A(e0), A(e1), A(t1), A(t0)); // a stripe out toward the tip
  line(g, ink, 0.3, A(lerp(w.root[0], w.root[1], 0.5)), A(lerp(w.tip[0], w.tip[1], 0.5))); // spar line
  if (near) jet(w.jet, w.s);
  if (k > 0.5) { g.globalAlpha = (k - 0.5) * 0.8; const [x, y] = A(w.wl); line(g, '#ffffff', 0.35, [x, y], [x - 8 - speed * 1.2, y]); g.globalAlpha = 1; } // contrail
}
function drawJetWings(g: G, base: string, ink: string, accent: string, hip: P, shoulder: P, t: number, speed: number) {
  jetWing(g, 'far', base, ink, accent, hip, shoulder, t, speed);
}
/** Back items that wrap round in front of the torso (only the jet wings' near wing so far). */
export function drawBackFront(g: G, value: OutfitLook['back'], hip: P, shoulder: P, t: number, speed: number) {
  const w = resolveWear(value); if (inactive(w) || w!.kind !== 'jetwings') return;
  jetWing(g, 'near', w!.base, w!.ink, w!.accent ?? w!.ink, hip, shoulder, t, speed);
}
const shadeHex = (hex: string, f: number) => {
  const n = parseInt(hex.slice(1, 7), 16), c = (v: number) => Math.max(0, Math.min(255, Math.round(v * f)));
  return `#${[(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => c(v).toString(16).padStart(2, '0')).join('')}`;
};
