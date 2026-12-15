import type { PaintLook } from '../types';
import { circle, line, oval, poly, quad, rect, ring, shade, TAU, type G, type P } from './prims';

/** Everything a bike drawer needs. Coordinates: ground contact at y = 0, facing +x, a rider ~24 px tall. */
export interface BikeCtx {
  g: G; t: number; speed: number;
  /** Wheel rotation (radians) and crank angle (radians). */
  spin: number; th: number;
  color: string; paint: PaintLook;
  /** Frame colour at u ∈ [0, 1] along the bike (back → front). */
  frame(u?: number): string;
  /** A frame tube in the paint (with glow if the paint has it). */
  tube(a: P, b: P, w?: number): void;
  wheel(x: number, y: number, r: number, o?: WheelOpts): void;
}
export interface WheelOpts { tyre?: number; white?: boolean; knobby?: boolean; disc?: string; glow?: string; spokes?: number; color?: string }

export interface BikeDef {
  hip: P; hand: P;
  /** Crank centre and radius ('pedal' legs). */
  bb?: P; cr?: number;
  /** Torso angle from vertical (radians, + leans forward). */
  lean: number;
  legs: 'pedal' | 'run' | 'dangle';
  /** Ground for running feet (default 0). */
  ground?: number;
  /** Whole-rig vertical bob / tilt (radians) at this moment. */
  bob?(c: BikeCtx): number;
  tilt?(c: BikeCtx): number;
  back?(c: BikeCtx): void;    // behind the rider (trails, flames)
  frameDraw(c: BikeCtx): void; // wheels + frame, between the far and near leg
  front?(c: BikeCtx): void;   // over the legs and torso (shells, armrests), under the head
  over?(c: BikeCtx): void;    // over everything (domes)
  /** A second rider (tandem stoker): drawn translucent, same crank. */
  stoker?: { hip: P; hand: P; bb: P; lean: number };
  /** Projector-trailer hitch (x of the rear axle). */
  hitch?: number;
}

const WOOD = '#c8a85a';
const dark = '#1b1b22';

/** Classic diamond frame between rear axle `r`, bottom bracket `bb`, seat top `s`, head top `h`, front axle `f`. */
function diamond(c: BikeCtx, r: P, bb: P, s: P, h: P, f: P) {
  c.tube(r, bb); c.tube(bb, s); c.tube(s, r); c.tube(bb, h); c.tube(s, h); c.tube(h, f);
}
const saddle = (g: G, x: number, y: number, w = 2.8) => line(g, '#333', 1.4, [x - w / 2, y], [x + w / 2, y]);
const crank = (c: BikeCtx, bb: P, cr: number) => line(c.g, '#999', 0.8, bb, [bb[0] + Math.cos(c.th) * cr, bb[1] + Math.sin(c.th) * cr]);

const road: BikeDef = {
  hip: [-3.6, -14], hand: [7.2, -13.7], bb: [0, -5.5], cr: 2.5, lean: 0.8, legs: 'pedal', hitch: -8,
  frameDraw: (c) => {
    c.wheel(-8, -5.5, 5, { tyre: 1.1 }); c.wheel(8, -5.5, 5, { tyre: 1.1 });
    diamond(c, [-8, -5.5], [0, -5.5], [-3.6, -12.8], [5.5, -12.3], [8, -5.5]);
    saddle(c.g, -3.6, -13.3); line(c.g, '#273043', 1, [5.5, -12.3], [7.2, -13.7], [7.7, -12.2]); crank(c, [0, -5.5], 2.5);
  },
};

// Spin-Fu bike: a buzzsaw rear wheel and a pool-noodle prop up front, ink-outlined pink tubes, chasing marquee bulbs.
const FU = { ink: '#15151c', pink: '#ff3b7d', gold: '#ffd23b', cyan: '#38e8ff', white: '#f4f6fa' };
const FR: P = [-8, -5.5], FF: P = [8, -5.5], FBB: P = [0, -5.5], FS: P = [-3.6, -12.8], FH: P = [5.5, -12.3];
const arm = (at: P, r: number, a: number): P => [at[0] + Math.cos(a) * r, at[1] + Math.sin(a) * r];
/** Tubes with an ink outline underneath, so the frame holds up against dark stages at 1:1. */
function fuTubes(c: BikeCtx, list: Array<[P, P]>, col: string, w = 1.4) {
  for (const [a, b] of list) line(c.g, FU.ink, w + 1.1, a, b);
  for (const [a, b] of list) line(c.g, col, w, a, b);
}
/** Chrome buzzsaw: 8 teeth, ink edge, with a pink slot and a gold stud so the spin is obvious. */
function fuSaw(c: BikeCtx, at: P) {
  const g = c.g;
  for (const [r0, r1, col] of [[4.2, 6.0, FU.ink], [4.2, 5.2, '#e6ebf2']] as Array<[number, number, string]>)
    for (let i = 0; i < 8; i++) { const a = c.spin + (i / 8) * TAU, b = a + 0.5; poly(g, col, arm(at, r0, a - 0.05), arm(at, r1, a + 0.12), arm(at, r0, b)); }
  circle(g, FU.ink, at[0], at[1], 4.9); circle(g, '#c3cad4', at[0], at[1], 4.4); circle(g, '#8791a0', at[0], at[1], 3.0);
  poly(g, FU.ink, at, arm(at, 4.3, c.spin - 0.6), arm(at, 4.3, c.spin + 0.6)); poly(g, FU.pink, at, arm(at, 4.1, c.spin - 0.5), arm(at, 4.1, c.spin + 0.5));
  circle(g, FU.gold, ...arm(at, 2.3, c.spin + Math.PI), 0.8); circle(g, FU.ink, at[0], at[1], 1.1); circle(g, '#8e98a6', at[0], at[1], 0.6);
}
/** Pool-noodle propeller: three ink-edged noodle blades with ball tips; one gold tip marks the turn. */
function fuProp(c: BikeCtx, at: P) {
  const g = c.g;
  ring(g, FU.ink, 1.7, at[0], at[1], 4.7); ring(g, FU.gold, 0.95, at[0], at[1], 4.7);
  const tips: P[] = [];
  for (let i = 0; i < 3; i++) tips.push(arm(at, 3.5, c.spin * 1.6 + (i / 3) * TAU));
  for (const p of tips) line(g, FU.ink, 2.5, at, p);
  tips.forEach((p, i) => { line(g, i ? FU.cyan : '#7af1ff', 1.5, at, p); circle(g, FU.ink, p[0], p[1], 1.25); circle(g, i ? FU.pink : FU.gold, p[0], p[1], 0.85); });
  circle(g, FU.ink, at[0], at[1], 1.1); circle(g, FU.white, at[0], at[1], 0.6);
}
function fuSpinFuFrame(c: BikeCtx) {
  fuSaw(c, FR); fuProp(c, FF);
  fuTubes(c, [[FR, FBB], [FBB, FS], [FS, FR], [FBB, FH], [FH, FF]], FU.pink, 1.5);
  line(c.g, FU.ink, 2.7, FS, FH); line(c.g, FU.gold, 1.6, FS, FH);
  for (let i = 0; i < 4; i++) { const u = (i + 0.5) / 4, on = (Math.floor(c.t * 8) + i) % 2 === 0; circle(c.g, on ? '#fff6c8' : '#a8862a', FS[0] + (FH[0] - FS[0]) * u, FS[1] + (FH[1] - FS[1]) * u - 0.1, 0.45); }
  line(c.g, '#333', 1.4, [-5, -13.3], [-2.2, -13.3]); line(c.g, '#273043', 1, FH, [7.2, -13.7], [7.7, -12.2]);
  crank(c, FBB, 2.5);
}

export const BIKES: Record<string, BikeDef> = {
  road,
  fu_spin_fu_bike: { ...road, frameDraw: fuSpinFuFrame },
  bmx: {
    hip: [-2.8, -12.6], hand: [5.4, -14.2], bb: [0, -3.8], cr: 2.6, lean: 0.55, legs: 'pedal', hitch: -5.5,
    frameDraw: (c) => {
      c.wheel(-5.5, -3.4, 3.4, { tyre: 1.9 }); c.wheel(5.5, -3.4, 3.4, { tyre: 1.9 });
      diamond(c, [-5.5, -3.4], [0, -3.8], [-2.6, -10.4], [4.2, -10], [5.5, -3.4]);
      line(c.g, '#333', 1, [4.2, -10], [5, -14]); line(c.g, '#333', 0.8, [4.4, -14.2], [6, -14.2]); saddle(c.g, -2.7, -11.4, 2.2); crank(c, [0, -3.8], 2.6);
    },
  },
  mtb: {
    hip: [-3, -14], hand: [6.2, -13.4], bb: [0, -5], cr: 2.8, lean: 0.65, legs: 'pedal', hitch: -7,
    frameDraw: (c) => {
      c.wheel(-7, -4.6, 4.6, { tyre: 2.4, knobby: true }); c.wheel(7, -4.6, 4.6, { tyre: 2.4, knobby: true });
      c.tube([-7, -4.6], [0, -5]); c.tube([0, -5], [-3, -12.4]); c.tube([-3, -11], [-7, -4.6]); c.tube([0, -5], [4.8, -11.6], 1.6); c.tube([-3, -11.4], [4.8, -11.6]);
      line(c.g, '#555', 1.8, [4.8, -11.6], [5.8, -8]); line(c.g, '#999', 1.1, [5.8, -8], [7, -4.6]);
      saddle(c.g, -3, -13); line(c.g, '#333', 1.1, [4.8, -11.6], [5.6, -13.2], [7, -13.2]); crank(c, [0, -5], 2.8);
    },
  },
  cruiser: {
    hip: [-3.6, -13.6], hand: [4, -15.2], bb: [0, -4.8], cr: 2.6, lean: 0.2, legs: 'pedal', hitch: -7.4,
    frameDraw: (c) => {
      for (const x of [-7.4, 7.4]) { c.wheel(x, -4.8, 4.8, { tyre: 1.8, white: true }); c.g.strokeStyle = c.frame(); c.g.lineWidth = 0.7; c.g.beginPath(); c.g.arc(x, -4.8, 5.8, Math.PI * 1.1, Math.PI * 1.9); c.g.stroke(); }
      quad(c.g, c.frame(0.5), 1.4, [-7.4, -4.8], [-2, -13], [5.4, -11.6]); c.tube([0, -4.8], [-3.4, -12.4]); quad(c.g, c.frame(0.5), 1.4, [0, -4.8], [2, -9], [5.4, -11.4]); c.tube([5.4, -11.6], [7.4, -4.8]);
      line(c.g, '#c6ccd6', 1, [5.4, -11.6], [5.6, -14.4]); quad(c.g, '#c6ccd6', 0.9, [5.6, -14.4], [5, -16.4], [3.6, -15.4]); saddle(c.g, -3.6, -13, 3.4); crank(c, [0, -4.8], 2.6);
      poly(c.g,shade(c.frame(),.83),[-1.7,-5.8],[2,-5.7],[2.8,-4.5],[-1.7,-4.3]);
    },
  },
  pennyfarthing: {
    hip: [1, -21], hand: [6, -20.4], bb: [3, -11], cr: 2.4, lean: 0.12, legs: 'pedal', hitch: -10,
    frameDraw: (c) => {
      c.wheel(3, -11, 11, { tyre: 1.4, spokes: 6 }); c.wheel(-10, -2.6, 2.6, { tyre: 1.2 });
      quad(c.g, c.frame(0.4), 1.5, [3.4, -21.6], [-6, -20], [-10, -2.6]); line(c.g, c.frame(0.9), 1.2, [3.4, -21.6], [3, -11]);
      saddle(c.g, 0.8, -21.8, 2.4); quad(c.g, '#c6ccd6', 0.9, [2.2, -22.4], [4, -23.6], [6.4, -21]); crank(c, [3, -11], 2.4);
    },
  },
  tricycle: {
    hip: [-1.6, -11.2], hand: [5, -12.6], bb: [5, -5], cr: 2, lean: 0.08, legs: 'pedal', hitch: -5,
    frameDraw: (c) => {
      c.wheel(-4.2, -2.9, 2.6, { tyre: 1.4, color: '#2a2a33' }); c.wheel(-5.2, -2.6, 2.6, { tyre: 1.4 });
      c.wheel(5, -5, 5, { tyre: 1.6 });
      c.tube([-5.2, -2.6], [-1.6, -9.6]); c.tube([-1.6, -9.6], [4.4, -10.4], 1.6); c.tube([4.4, -10.4], [5, -5]);
      line(c.g, '#c6ccd6', 0.9, [4.4, -10.4], [4.6, -12.8], [5.6, -12.8]); saddle(c.g, -1.6, -10.2, 2.6); crank(c, [5, -5], 2);
    },
  },
  clown: {
    hip: [-1.2, -7.2], hand: [3.2, -8.6], bb: [0, -2.2], cr: 1.4, lean: 0.25, legs: 'pedal', hitch: -3,
    frameDraw: (c) => {
      c.wheel(-3, -2, 2, { tyre: 1.2 }); c.wheel(3, -2, 2, { tyre: 1.2 });
      diamond(c, [-3, -2], [0, -2.2], [-1.2, -6], [2.4, -6], [3, -2]);
      line(c.g, '#333', 0.9, [2.4, -6], [2.8, -8.6], [3.8, -8.6]); circle(c.g, '#e8322b', 4.2, -9, 0.9); saddle(c.g, -1.2, -6.6, 2); crank(c, [0, -2.2], 1.4);
    },
  },
  chopper: {
    hip: [-4.2, -11.4], hand: [4.4, -19.6], bb: [-1, -4.8], cr: 2.6, lean: -0.18, legs: 'pedal', hitch: -8,
    frameDraw: (c) => {
      c.wheel(-8, -4.4, 4.4, { tyre: 2.2 }); c.wheel(10.4, -3.6, 3.6, { tyre: 1.4 });
      c.tube([-8, -4.4], [-1, -4.8]); c.tube([-1, -4.8], [-4.4, -10.2]); c.tube([-4.4, -10.2], [-8, -4.4]); c.tube([-1, -4.8], [3.2, -12.6]); c.tube([-4.4, -10.2], [3.2, -12.6]);
      line(c.g, '#c6ccd6', 1.1, [3.2, -12.6], [10.4, -3.6]);
      line(c.g, '#333', 2, [-7.6, -11], [-2.2, -11]); line(c.g, '#c6ccd6', 0.8, [-7.4, -11], [-8.4, -14.4]);
      quad(c.g, '#c6ccd6', 0.9, [3.2, -12.6], [2.6, -20], [4.8, -19.8]); crank(c, [-1, -4.8], 2.6);
    },
  },
  hobbyhorse: {
    hip: [-1, -12.6], hand: [4.6, -15], lean: 0.25, legs: 'run', hitch: -9,
    frameDraw: (c) => {
      c.wheel(-9, -1.6, 1.6, { tyre: 1 });
      line(c.g, WOOD, 1, [-9, -1.6], [5.4, -16.4]);
      oval(c.g, c.frame(), 6.4, -17.6, 2.6, 1.6, 0.5); oval(c.g, c.frame(), 8.4, -16.6, 1.6, 1, 0.3); poly(c.g, c.frame(), [5.4, -19], [6, -21], [6.6, -18.8]);
      circle(c.g, dark, 7, -18, 0.35); for (let i = 0; i < 4; i++) line(c.g, c.color, 0.8, [4.4 + i * 0.7, -18.6 - i * 0.2], [3.6 + i * 0.6, -17]);
    },
  },
  tandem: {
    hip: [-3, -14], hand: [6.8, -13.6], bb: [0, -5], cr: 2.8, lean: 0.8, legs: 'pedal', hitch: -16,
    stoker: { hip: [-12, -14], hand: [-4.6, -14.6], bb: [-9, -5], lean: 0.7 },
    frameDraw: (c) => {
      c.wheel(-16, -4.5, 4.5); c.wheel(7, -4.5, 4.5);
      c.tube([-16, -4.5], [-9, -5]); c.tube([-9, -5], [0, -5]); c.tube([-9, -5], [-12.2, -12.5]); c.tube([-12.2, -12.5], [-16, -4.5]);
      c.tube([-12.2, -12.2], [-3.2, -12.5]); c.tube([0, -5], [-3.2, -12.5]); c.tube([0, -5], [5, -12]); c.tube([-3.2, -12.5], [5, -12]); c.tube([5, -12], [7, -4.5]);
      saddle(c.g, -12.1, -13.2); saddle(c.g, -3.1, -13.2); line(c.g, '#333', 1, [-3.2, -12.5], [-3.6, -14.6], [-4.4, -14.6]);
      line(c.g, '#333', 1.3, [5, -12], [6.6, -13.6], [7.4, -12.4]); crank(c, [0, -5], 2.8); crank(c, [-9, -5], 2.8);
    },
  },
  cargo: {
    hip: [-5, -14], hand: [3.6, -15], bb: [-2, -5], cr: 2.8, lean: 0.4, legs: 'pedal', hitch: -9,
    frameDraw: (c) => {
      c.wheel(-9, -4.5, 4.5); c.wheel(11, -3, 3);
      c.tube([-9, -4.5], [-2, -5]); c.tube([-2, -5], [-5.2, -12.5]); c.tube([-5.2, -12.5], [-9, -4.5]); c.tube([-2, -5], [11, -3.6]); c.tube([-5.2, -12.4], [2, -12.6]);
      line(c.g, '#c6ccd6', 1, [2, -12.6], [2.6, -15.2], [4, -15.2]); line(c.g, '#999', 0.6, [2, -12.6], [11, -3]);
      saddle(c.g, -5, -13.2); crank(c, [-2, -5], 2.8);
    },
    front: (c) => {
      rect(c.g,'#a87944',3,-11,9.4,6.6);rect(c.g,'#bc9155',3,-11,2,6.6);
      for(let y=-9.2;y<-4.5;y+=1.6)rect(c.g,'#795735',3,y,9.4,.4);
      rect(c.g,'#dec18a',3,-11.4,9.4,.8);rect(c.g,'#715034',6.2,-10.1,2.8,.6);
      rect(c.g,c.frame(),2.8,-4.7,9.8,.7);
    },
  },
  recumbent: {
    hip: [-3.4, -7.4], hand: [-0.4, -7.6], bb: [8.6, -9.6], cr: 2.2, lean: -1.05, legs: 'pedal', hitch: -9,
    frameDraw: (c) => {
      c.wheel(-9, -4, 4); c.wheel(8, -3, 3);
      c.tube([-9, -4], [-3, -6]); c.tube([-3, -6], [8.6, -9.6]); c.tube([4.6, -8.4], [8, -3]);
      line(c.g, '#333', 1.6, [-6.6, -6.2], [-1.6, -6.2]); line(c.g, '#333', 1.6, [-6.6, -6.2], [-8.4, -12]); crank(c, [8.6, -9.6], 2.2);
    },
  },
  velomobile: {
    hip: [-3.4, -7.4], hand: [-0.4, -7.6], bb: [8.6, -9.6], cr: 2.2, lean: -1.05, legs: 'pedal', hitch: -9,
    frameDraw: (c) => { c.wheel(-8, -2.6, 2.6, { tyre: 1.2 }); c.wheel(7, -2.6, 2.6, { tyre: 1.2 }); },
    front: (c) => {
      const g = c.g; g.fillStyle = c.frame(0.5); g.beginPath(); g.moveTo(-13, -5); g.quadraticCurveTo(-10, -13, -2, -12.6); g.lineTo(0.6, -12.8);
      g.quadraticCurveTo(10, -12.4, 13.6, -5); g.quadraticCurveTo(12, -2, 6, -2.4); g.lineTo(-9, -2.4); g.quadraticCurveTo(-13, -2.6, -13, -5); g.closePath(); g.fill();
      line(g, shade(c.frame(0.5), 0.7), 0.5, [-11, -4.6], [12, -4.6]); oval(g, '#15151c', -4.6, -12.4, 2.6, 0.8);
    },
  },
  sofa: {
    hip: [-5.4, -9.4], hand: [1.8, -9.8], bb: [5, -5.6], cr: 1.8, lean: -0.3, legs: 'pedal', hitch: -9,
    frameDraw: (c) => {
      for (const x of [-8.6, -3, 3, 8]) c.wheel(x, -1.4, 1.4, { tyre: 0.8, spokes: 1 });
      const s = c.frame(); rect(c.g, s, -11, -8.4, 19.6, 4); rect(c.g, shade(s, 0.85), -11.4, -16.4, 3.4, 12); rect(c.g, shade(s, 1.15), -8, -9.6, 13, 1.6); crank(c, [5, -5.6], 1.8);
      rect(c.g,shade(s,1.12),-10.8,-15.9,2.2,7.2);rect(c.g,shade(s,.7),-3,-9.5,.4,1.6);
      for(const yy of [-13.7,-11.2])rect(c.g,shade(s,.65),-9.6,yy,.5,.5);
    },
    front: (c) => { const s = c.frame(); rect(c.g, shade(s, 0.85), 5.6, -10.8, 3.4, 6.4); circle(c.g, shade(s, 0.85), 7.3, -10.8, 1.7); },
  },
  bamboo: {
    hip: [-3, -14], hand: [6.8, -13.6], bb: [0, -5], cr: 2.8, lean: 0.8, legs: 'pedal', hitch: -7,
    frameDraw: (c) => {
      c.wheel(-7, -4.5, 4.5); c.wheel(7, -4.5, 4.5);
      const t = (a: P, b: P) => { line(c.g, WOOD, 1.5, a, b); for (let k = 0.33; k < 1; k += 0.33) circle(c.g, shade(WOOD, 0.6), a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, 0.55); };
      t([-7, -4.5], [0, -5]); t([0, -5], [-3.2, -12.5]); t([-3.2, -12.5], [-7, -4.5]); t([0, -5], [5, -12]); t([-3.2, -12.5], [5, -12]);
      c.tube([5, -12], [7, -4.5]); saddle(c.g, -3.1, -13.2); line(c.g, c.frame(), 1.3, [5, -12], [6.6, -13.6], [7.4, -12.4]); crank(c, [0, -5], 2.8);
    },
  },
  ostrich: {
    hip: [-1, -17.6], hand: [4.2, -19], lean: 0.2, legs: 'dangle', hitch: -6,
    frameDraw: (c) => {
      const g = c.g, ph = c.th;
      for (const [a, col] of [[ph + Math.PI, '#c99a72'], [ph, '#e9b48a']] as const) {
        const knee: P = [Math.sin(a) * 2.6 - 0.4, -8 + Math.cos(a) * 0.6], foot: P = [Math.sin(a) * 4.4, -Math.max(0, Math.cos(a)) * 2.4];
        line(g, col, 0.9, [0, -13], knee, foot); line(g, col, 0.6, foot, [foot[0] + 1.2, foot[1]]);
      }
      oval(g, '#3b3030', -0.6, -14.6, 5.4, 3.2); for (let i = 0; i < 3; i++) oval(g, '#f5f5fa', -5.8 - i * 0.4, -16 + i * 1.2, 1.8, 0.8, -0.4);
      rect(g, c.frame(), -2.6, -17.8, 4.4, 2);
      quad(g, '#e9b48a', 1.2, [3.8, -16], [7.4, -19], [6.6, -25]); circle(g, '#e9b48a', 7, -25.4, 1.3); poly(g, '#d68a3a', [8, -25.6], [9.8, -25.2], [8, -24.8]); circle(g, dark, 7.4, -25.8, 0.3);
    },
  },
  swan: {
    hip: [-3, -10.6], hand: [3, -12], bb: [3, -7], cr: 1.8, lean: 0.06, legs: 'pedal', hitch: -8,
    frameDraw: (c) => { c.wheel(-6, -2, 2, { tyre: 1 }); c.wheel(5, -2, 2, { tyre: 1 }); },
    front: (c) => {
      const g = c.g; g.fillStyle = '#f5f5fa'; g.beginPath(); g.moveTo(-12, -10); g.quadraticCurveTo(-9, -3, 0, -2.6); g.quadraticCurveTo(8, -2.6, 9, -8); g.lineTo(-12, -10); g.closePath(); g.fill();
      line(g, c.frame(), 0.8, [-11, -9.2], [8.4, -8]);
      quad(g, '#f5f5fa', 2.2, [6.6, -8], [12, -14], [7.6, -20]); circle(g, '#f5f5fa', 8, -21, 1.6); poly(g, '#ff8a1a', [9.4, -21.4], [11.4, -20.6], [9.4, -20.2]); circle(g, dark, 8.4, -21.6, 0.3);
    },
  },
  ufo: {
    hip: [-1, -9.4], hand: [3.2, -10.6], bb: [2, -7], cr: 1.6, lean: 0.12, legs: 'pedal', hitch: -9,
    bob: (c) => -3 + Math.sin(c.t * 2.2) * 0.8,
    back: (c) => { const g = c.g; g.save(); g.globalAlpha *= 0.18; poly(g, '#9fffe0', [-4, -3], [4, -3], [7, 3], [-7, 3]); g.restore(); },
    frameDraw: () => {},
    front: (c) => {
      const g = c.g; oval(g, shade(c.frame(), 0.8), 0, -5, 11.6, 2.6); oval(g, c.frame(), 0, -5.8, 11, 1.6);
      for (let i = 0; i < 6; i++) circle(g, Math.floor(c.t * 4 + i) % 3 === 0 ? '#fff3a0' : '#5d636e', -8.6 + i * 3.4, -4.6, 0.55);
    },
    over: (c) => { const g = c.g; g.fillStyle = '#bfefff40'; g.strokeStyle = '#e8f6ffaa'; g.lineWidth = 0.6; g.beginPath(); g.ellipse(1, -6.2, 6.4, 9.6, 0, Math.PI, TAU); g.fill(); g.stroke(); },
  },
  carousel: {
    hip: [-1, -16], hand: [2.6, -18.2], lean: 0.1, legs: 'dangle', hitch: -9,
    bob: (c) => Math.sin(c.th) * 1.4 - 2,
    frameDraw: (c) => {
      const g = c.g, b = Math.sin(c.th) * 1.4 - 2; // undo the bob for the base (it stays on the road)
      g.save(); g.translate(0, -b);
      for (const x of [-7, 7]) c.wheel(x, -1.4, 1.4, { tyre: 0.9, spokes: 1 });
      rect(g, '#b23a5a', -9, -3.4, 18, 1.6); for (let x = -8; x < 9; x += 2) circle(g, '#ffd23b', x, -2.6, 0.35);
      g.restore();
      line(g, '#ffd23b', 0.9, [0.6, -30 - b], [0.6, -3.4 - b]);
      oval(g, '#f5f5fa', -0.6, -13, 5.2, 2.6); poly(g, '#f5f5fa', [3, -14], [6, -19], [8, -18], [5.6, -13]); oval(g, '#f5f5fa', 7.4, -17.8, 1.8, 1.1, 0.6);
      line(g, '#f5f5fa', 1, [-4, -11.6], [-6.4, -8.6]); line(g, '#f5f5fa', 1, [3, -11.6], [5.4, -8.8]); quad(g, c.color, 1, [-5.6, -13.6], [-8, -13], [-8.2, -10]);
      for (let i = 0; i < 3; i++) line(g, c.color, 0.7, [3.6 + i * 0.8, -16.4 - i * 0.6], [2.8 + i * 0.8, -15]); circle(g, dark, 7.8, -18.2, 0.3); rect(g, c.frame(), -2.4, -15.8, 4, 1.6);
    },
  },
  tron: {
    hip: [-4, -10.6], hand: [5, -10.4], bb: [-1, -6], cr: 0.01, lean: 1.2, legs: 'pedal', hitch: -8,
    frameDraw: (c) => {
      const g = c.g, col = c.frame();
      for (const x of [-7, 7]) c.wheel(x, -4.2, 4.2, { disc: '#0a0d14', glow: col });
      poly(g, '#0a0d14', [-11, -4], [-8.6, -9.4], [-2, -10.2], [6, -10], [11, -6], [9, -3.6], [-9, -3.6]);
      g.save(); g.shadowColor = col; g.shadowBlur = 3; line(g, col, 0.6, [-10.4, -4.4], [-8.4, -9], [-2, -9.8], [6, -9.6], [10.4, -6]); g.restore();
    },
  },
  rocket: {
    ...road,
    back: (c) => {
      const g = c.g, p = Math.min(1, c.speed / 9), fl = 3 + p * 9 + Math.sin(c.t * 40) * 1.2;
      poly(g, '#ffd23b', [-12.2, -15.2], [-12.2 - fl, -14], [-12.2, -12.8]); poly(g, '#ff5a1a', [-12.2, -14.8], [-12.2 - fl * 0.6, -14], [-12.2, -13.2]);
    },
    front: (c) => { rect(c.g, '#c6ccd6', -12, -15.4, 8, 2.8); poly(c.g, '#e8322b', [-4, -15.4], [-1.6, -14], [-4, -12.6]); rect(c.g, '#e8322b', -12.4, -15.6, 1.2, 3.2); },
  },
  moonrover: {
    hip: [-3.2, -14.4], hand: [6.2, -14], bb: [0, -5.6], cr: 2.6, lean: 0.6, legs: 'pedal', hitch: -8.5,
    back: (c) => { // high-gain dish on a mast, and a pennant in the rider's colour
      const g = c.g, sway = Math.sin(c.t * 1.3) * 0.15;
      line(g, '#9aa3b2', 0.6, [-6.8, -10.2], [-7.4, -19.6]);
      g.save(); g.translate(-7.4, -21.2); g.rotate(-0.45 + sway * 0.2);
      g.fillStyle = '#e9ebf1'; g.beginPath(); g.ellipse(0, 0, 4.6, 2.4, 0, 0, Math.PI); g.closePath(); g.fill(); // the bowl
      g.fillStyle = '#c3c9d6'; g.beginPath(); g.ellipse(0, 0, 4.6, 0.9, 0, 0, Math.PI * 2); g.fill(); // its open face
      g.strokeStyle = '#9aa3b2'; g.lineWidth = 0.25; for (const k of [-0.6, 0, 0.6]) { g.beginPath(); g.moveTo(k * 4.4, 0); g.quadraticCurveTo(k * 3, 2, 0, 2.4); g.stroke(); }
      line(g, '#7c8597', 0.3, [-2.6, -0.3], [0, -2.6], [2.6, -0.3]); circle(g, '#d9a93a', 0, -2.6, 0.5); // feed horn on its struts
      g.restore();
      line(g, '#c6ccd6', 0.4, [-9.8, -10.2], [-10.6, -19.4]);
      poly(g, c.color, [-10.6, -19.4], [-7.4 + Math.sin(c.t * 5) * 0.4, -18.6], [-10.5, -17.6]);
    },
    frameDraw: (c) => {
      const g = c.g;
      for (const x of [-8.5, 8.5]) { // woven zinc mesh tyres with titanium chevrons, under a fender in the paint
        const y = -5.4, r = 5.2;
        g.save(); g.globalAlpha *= 0.55; for (let i = 0; i < 4; i++) { const a = c.spin + (i * Math.PI) / 4; line(g, '#b7a676', 0.35, [x - Math.cos(a) * r, y - Math.sin(a) * r], [x + Math.cos(a) * r, y + Math.sin(a) * r]); } g.restore();
        ring(g, '#7b6c46', 1.9, x, y, r); ring(g, '#d8c58a', 0.4, x, y, r - 0.5); ring(g, '#d8c58a', 0.3, x, y, r + 0.55);
        for (let i = 0; i < 10; i++) {
          const a = c.spin + (i * TAU) / 10, ca = Math.cos(a), sa = Math.sin(a), tx = -sa, ty = ca, R = r + 0.15;
          line(g, '#3c3f48', 0.45, [x + ca * (R + 0.5) - tx * 0.8, y + sa * (R + 0.5) - ty * 0.8], [x + ca * (R - 0.3), y + sa * (R - 0.3)], [x + ca * (R + 0.5) + tx * 0.8, y + sa * (R + 0.5) + ty * 0.8]);
        }
        circle(g, '#d9a93a', x, y, 1.1); circle(g, '#7a5a1a', x, y, 0.4);
        g.strokeStyle = c.frame(x < 0 ? 0.15 : 0.85); g.lineWidth = 1.2; g.beginPath(); g.arc(x, y, r + 1.6, Math.PI * 1.08, Math.PI * 1.92); g.stroke();
      }
      c.tube([-8.5, -5.4], [-5, -9.4]); c.tube([8.5, -5.4], [5.4, -9.4]); c.tube([0, -5.6], [0, -9.4]); c.tube([-3.2, -9.6], [-3.2, -13.2]); c.tube([5.4, -9.6], [6, -13.6]);
      // the chassis deck in crinkled gold foil
      rect(g, '#c8962e', -10, -10.6, 20, 1.6);
      for (let i = 0; i < 10; i++) rect(g, i % 3 === 0 ? '#f2d27a' : i % 3 === 1 ? '#a87a22' : '#e0b44c', -10 + i * 2 + (i % 2) * 0.4, -10.6 + (i % 2) * 0.6, 1.2, 0.6);
      rect(g, '#e9ebf1', -9.4, -9.2, 3.6, 1.4); rect(g, '#b5bccb', -9.4, -8.2, 3.6, 0.4); // battery box
      saddle(g, -3.2, -13.9, 3); line(g, '#273043', 1, [6, -13.6], [6.8, -14.6], [7.6, -13.4]);
      line(g, '#9aa3b2', 0.5, [8.6, -10.6], [9, -12.6]); rect(g, '#2a2e3a', 8.2, -14, 2.2, 1.5); rect(g, '#7ad0ff', 10, -13.6, 0.5, 0.7); // TV camera
      crank(c, [0, -5.6], 2.6);
    },
  },
  streamliner: {
    hip: [-3.4, -13.2], hand: [7.2, -11.4], bb: [0, -5.2], cr: 2.4, lean: 1.05, legs: 'pedal', hitch: -9,
    back: (c) => { // the tail fin and the drag-chute pack (it pops out behind you flat out)
      const g = c.g, col = c.frame(0.1);
      poly(g, shade(col, 0.8), [-18, -7.6], [-16.4, -16.6], [-14, -16.6], [-12.8, -8.2]);
      line(g, shade(col, 1.35), 0.4, [-16.4, -16.4], [-14.2, -16.4]); rect(g, '#ffffff', -15.6, -14.4, 1.8, 0.6);
      oval(g, '#2a2a33', -19.8, -4.4, 1.2, 1.1);
      const out = Math.max(0, Math.min(1, (c.speed - 14) / 6));
      if (out > 0) {
        const wob = Math.sin(c.t * 9) * 0.6;
        g.save(); g.globalAlpha *= out; line(g, '#c6ccd6', 0.25, [-20.4, -4.4], [-27, -7.2 + wob], [-20.4, -4.4], [-27, -1.6 + wob]);
        oval(g, '#f5f5fa', -27.6, -4.4 + wob, 1.4, 3.4); poly(g, '#e8322b', [-27.4, -6.6 + wob], [-26.6, -4.4 + wob], [-27.4, -2.2 + wob]); g.restore();
      }
    },
    frameDraw: (c) => {
      const g = c.g;
      c.wheel(-8, -4.4, 4.4, { tyre: 1 }); c.wheel(8, -4.4, 4.4, { tyre: 1 }); // only their bottoms show under the shell
      crank(c, [0, -5.2], 2.4);
      g.fillStyle = c.frame(0.5); g.beginPath(); g.moveTo(-19.8, -4.6); g.quadraticCurveTo(-17, -8.4, -9, -8.6); g.lineTo(4, -8.8);
      g.quadraticCurveTo(14, -8.4, 18.6, -4.2); g.quadraticCurveTo(17.4, -2, 12, -1.9); g.lineTo(-14, -1.9); g.quadraticCurveTo(-18.6, -2.2, -19.8, -4.6); g.closePath(); g.fill();
      if (c.paint.kind === 'glow') { g.save(); g.globalAlpha *= 0.3; g.strokeStyle = c.frame(0.5); g.lineWidth = 1.4; g.stroke(); g.restore(); }
      quad(g, shade(c.frame(0.5), 1.35), 0.5, [-17, -7.6], [-8, -8.6], [6, -8.6]); // top highlight
      quad(g, shade(c.frame(0.5), 0.7), 0.6, [-17.6, -2.8], [0, -2.2], [16.4, -2.6]); // underbelly
      line(g, '#ffffff', 0.8, [-18.6, -5.4], [17.4, -5.4]); line(g, '#e8322b', 0.4, [-18.2, -4.8], [17, -4.8]); // racing stripes
      circle(g, '#ffffff', 2, -5.2, 2); line(g, '#15151c', 0.5, [1.6, -6], [2.2, -6.4], [2.2, -4]); // number roundel
      for (const x of [-8, 8]) oval(g, shade(c.frame(0.5), 0.55), x, -2.1, 3.4, 0.5); // wheel slots
    },
    front: (c) => { // nose cowl and the bubble screen in front of the hands
      const g = c.g;
      g.fillStyle = c.frame(0.8); g.beginPath(); g.moveTo(5, -8.7); g.quadraticCurveTo(12, -8.4, 15, -6.6); g.lineTo(6, -7.6); g.closePath(); g.fill();
      g.fillStyle = '#bfefff55'; g.strokeStyle = '#e8f6ffaa'; g.lineWidth = 0.5;
      g.beginPath(); g.moveTo(5.4, -8.6); g.quadraticCurveTo(8.6, -13.8, 12.6, -8.2); g.closePath(); g.fill(); g.stroke();
    },
  },
  tallbike: {
    hip: [-3, -24], hand: [6.8, -23.6], bb: [0, -15], cr: 2.8, lean: 0.8, legs: 'pedal', hitch: -7,
    frameDraw: (c) => {
      c.wheel(-7, -4.5, 4.5); c.wheel(7, -4.5, 4.5);
      diamond(c, [-7, -4.5], [0, -5], [-3.2, -12.5], [5, -12], [7, -4.5]);
      diamond(c, [-7, -14.5], [0, -15], [-3.2, -22.5], [5, -22], [6, -13]);
      c.tube([-7, -4.5], [-7, -14.5]); c.tube([5, -12], [6, -13]); line(c.g, '#555', 0.4, [0, -15], [-7, -4.5]);
      saddle(c.g, -3.1, -23.2); line(c.g, '#333', 1.3, [5, -22], [6.6, -23.6], [7.4, -22.4]); crank(c, [0, -15], 2.8);
    },
  },
  unicycle: {
    hip: [0, -15.6], hand: [5.6, -18.6], bb: [0, -5.4], cr: 2.4, lean: 0.04, legs: 'pedal', hitch: -5.4,
    tilt: (c) => Math.sin(c.t * 3.1) * 0.06,
    frameDraw: (c) => { c.wheel(0, -5.4, 5.4, { tyre: 1.6 }); c.tube([0, -5.4], [0, -14.6], 1.4); saddle(c.g, 0, -15, 3); crank(c, [0, -5.4], 2.4); },
  },
  broom: {
    hip: [-1, -11.8], hand: [5.2, -12], lean: 0.35, legs: 'dangle', hitch: -12,
    bob: (c) => -2 + Math.sin(c.t * 1.7) * 1.2,
    back: (c) => { for (let i = 0; i < 6; i++) { const k = (c.t * 1.2 + i / 6) % 1; circle(c.g, c.frame(k), -14 - k * 18, -10 + Math.sin(i * 2.3 + c.t) * 2, 0.6 * (1 - k)); } },
    frameDraw: (c) => {
      line(c.g, '#8a5a2b', 1, [-10, -9.6], [9, -12.4]);
      for (let i = -2; i <= 2; i++) line(c.g, '#d9b45a', 0.6, [-9.6, -9.6], [-15, -9.6 + i * 1.3]);
      line(c.g, c.frame(), 0.9, [-10, -10.4], [-10, -8.8]);
    },
  },
  wheel: {
    hip: [-0.6, -9.4], hand: [3.4, -11.4], lean: 0.35, legs: 'run', ground: -1.4, hitch: -12,
    frameDraw: (c) => {
      const g = c.g, col = c.frame();
      ring(g, col, 1.3, 0, -12, 12); ring(g, shade(col, 0.7), 0.5, 0, -12, 10.8);
      for (let i = 0; i < 18; i++) { const a = c.spin * 0.4 + (i * TAU) / 18; line(g, shade(col, 0.85), 0.4, [Math.cos(a) * 10.8, -12 + Math.sin(a) * 10.8], [Math.cos(a) * 12, -12 + Math.sin(a) * 12]); }
      line(g, '#9a9aa8', 0.5, [0, -12], [0, -1.2]); circle(g, '#9a9aa8', 0, -12, 0.8);
    },
  },
};

/** Paint colour at u ∈ [0, 1] (rainbow cycles in time; fade blends frame → frame2). */
export function paintAt(p: PaintLook, t: number, u = 0.5): string {
  if (p.kind === 'rainbow') return `hsl(${Math.round((t * 70 + u * 160) % 360)} 90% 60%)`;
  if (p.kind === 'fade' && p.frame2) return mixHex(p.frame, p.frame2, u);
  return p.frame;
}
function mixHex(a: string, b: string, k: number): string {
  const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16);
  const ch = (s: number) => Math.round(((pa >> s) & 255) * (1 - k) + ((pb >> s) & 255) * k);
  return `#${((ch(16) << 16) | (ch(8) << 8) | ch(0)).toString(16).padStart(6, '0')}`;
}
