// RIPCORD v3 Impact: a cutout drawn as a puppet of its parts (foeParts.ts), so a struck body bends back and a
// launched one flails instead of rotating as one rigid card. Poses are rotations about each part's joint.
import type { ArtMode } from './foeArt';
import { partMatrices, type Part, type PartPose } from './foeParts';
import { artParts, partSprite, type PartSprite } from './foeSprites';

type G = CanvasRenderingContext2D;
export type Pose = (p: Part, i: number) => PartPose;

/**
 * Draw the cutout `name` as its parts at the origin (its feet anchor), posed by `pose`, in sprite space (the caller
 * has applied facing, lean and squash). Returns false when the cutout has no parts (draw the plain sprite instead).
 */
export function drawPuppet(g: G, name: string, u: number, mode: ArtMode, pose: Pose): boolean {
  const parts = artParts(name);
  if (!parts) return false;
  const sprites: PartSprite[] = [];
  for (let i = 0; i < parts.length; i++) {
    const s = partSprite(name, i, u, mode);
    if (!s) return false;
    sprites.push(s);
  }
  // joints in sprite px (the part sprites share the whole cutout's frame)
  const scaled = parts.map((p, i) => ({ ...p, jx: sprites[i].jx, jy: sprites[i].jy }));
  const M = partMatrices(scaled, pose);
  for (let i = 0; i < parts.length; i++) {
    const s = sprites[i];
    if (!parts[i].n) continue;
    g.save();
    g.translate(-s.ax, -s.ay);
    const [a, b, c, d, e, f] = M[i];
    g.transform(a, b, c, d, Math.round(e), Math.round(f));
    g.drawImage(s.c, 0, 0);
    g.restore();
  }
  return true;
}

const isHead = (p: Part) => p.name === 'head' || p.name === 'flame';
const isLimb = (p: Part) => p.name.startsWith('leg') || p.name === 'legs' || p.name === 'robe' || p.name === 'tail';

/**
 * The hurt pose: the head snaps back, weapon and arms fly back, legs buckle forward. `back` = +1 when "away from the
 * blade" is sprite +x, `k` 0..1 how deep into it.
 */
export function hurtPose(back: number, k: number): Pose {
  return (p) => {
    if (p.parent < 0) return { a: 0 };
    if (isHead(p)) return { a: 0.55 * back * k };
    if (isLimb(p)) return { a: -0.22 * back * k, sy: 1 - 0.1 * k };
    return { a: 0.75 * back * k };
  };
}

/** A launched body's flail: every limb whips about its joint, 15 drawn steps a second (hand-drawn snap). */
export function flailPose(s: number, seed: number, k = 1): Pose {
  const q = Math.floor(s * 15) / 15;
  return (p, i) => {
    if (p.parent < 0) return { a: 0 };
    const ph = seed * 1.7 + i * 2.1;
    return { a: p.amp * k * Math.sin(q * (14 + (i % 3) * 3) + ph) };
  };
}

/** A corpse at rest: limbs splayed at fixed angles (the seed picks which way each one fell). */
export function splayPose(seed: number): Pose {
  return (p, i) => {
    if (p.parent < 0) return { a: 0 };
    const sgn = ((seed * 7 + i * 3) % 2 ? 1 : -1) * (isHead(p) ? 0.6 : 1);
    return { a: p.amp * 0.7 * sgn };
  };
}
