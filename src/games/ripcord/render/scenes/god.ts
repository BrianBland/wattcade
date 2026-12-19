import type { DistrictTint } from '../scene';

// The dead god reclines on the horizon of every outdoor district: the ride's landmark. It
// starts small and hazy and looms closer and paler as the ride goes on (`near`, 0 to 1).
// Flat fills only, about twenty path ops, no gradients.
type G = CanvasRenderingContext2D;

const hex = (c: string) => {
  const n = parseInt(c.slice(1, 7), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
/** Mixes two #rrggbb colors, k = 0 gives a. */
export function mix(a: string, b: string, k: number) {
  const x = hex(a),
    y = hex(b);
  return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * k).toString(16).padStart(2, '0')).join('');
}

export type GodBox = { x: number; base: number; w: number; h: number };
/** Where the god lies in a W-wide sky with horizon hz and header bottom top. */
export function godBox(W: number, hz: number, top: number, near: number): GodBox {
  const sky = Math.max(60, hz - top);
  const w = W * (0.6 + 0.32 * near);
  const h = Math.min(w * 0.3, sky * (0.5 + 0.22 * near));
  return { x: W * (0.56 - 0.06 * near) - w / 2, base: hz - sky * 0.2, w, h };
}

export function deadGod(g: G, box: GodBox, far: string, tint: DistrictTint, near: number) {
  const { x: X, base: B, w, h } = box;
  const P = (u: number, v: number): [number, number] => [X + u * w, B - v * h];
  const bone = mix(far, tint.bone, 0.38 + 0.4 * near),
    shade = mix(far, tint.shade, 0.5),
    mound = mix(far, tint.shade, 0.25);
  const fill = (c: string, ...uv: number[]) => {
    g.fillStyle = c;
    g.beginPath();
    for (let i = 0; i < uv.length; i += 2) {
      const [px, py] = P(uv[i], uv[i + 1]);
      if (i) g.lineTo(px, py);
      else g.moveTo(px, py);
    }
    g.closePath();
    g.fill();
  };
  const dot = (c: string, u: number, v: number, r: number) => {
    const [px, py] = P(u, v);
    g.fillStyle = c;
    g.beginPath();
    g.arc(px, py, r * w, 0, Math.PI * 2);
    g.fill();
  };
  // the barrow it sank into
  g.fillStyle = mound;
  g.beginPath();
  g.ellipse(X + w * 0.5, B + h * 0.05, w * 0.56, h * 0.2, 0, Math.PI, 0);
  g.fill();
  // arm, flung down beside the ribs
  fill(bone, 0.22, 0.46, 0.26, 0.48, 0.32, 0.1, 0.5, 0.08, 0.5, 0.02, 0.28, 0.03);
  // ribcage hump
  {
    const [ax, ay] = P(0.19, 0.18),
      [cx, cy] = P(0.35, 1.18),
      [bx, by] = P(0.56, 0.22);
    g.fillStyle = bone;
    g.beginPath();
    g.moveTo(ax, ay);
    g.quadraticCurveTo(cx, cy, bx, by);
    g.lineTo(...P(0.56, 0.1));
    g.lineTo(...P(0.19, 0.1));
    g.fill();
  }
  // the gaps between ribs
  g.strokeStyle = shade;
  g.lineWidth = Math.max(1.5, w * 0.011);
  g.lineCap = 'round';
  for (let k = 0; k < 6; k++) {
    const u = 0.235 + k * 0.05,
      top = 0.22 + 0.66 * Math.sin((Math.PI * (u + 0.02 - 0.19)) / 0.37);
    g.beginPath();
    g.moveTo(...P(u, 0.2));
    g.quadraticCurveTo(...P(u + 0.008, top), ...P(u + 0.03, 0.2));
    g.stroke();
  }
  g.lineCap = 'butt';
  // spine and pelvis
  fill(bone, 0.54, 0.12, 0.54, 0.3, 0.61, 0.26, 0.66, 0.44, 0.73, 0.3, 0.74, 0.1);
  dot(shade, 0.665, 0.27, 0.016);
  // the raised knee
  fill(bone, 0.65, 0.34, 0.7, 0.28, 0.85, 0.86, 0.8, 0.93);
  fill(bone, 0.8, 0.9, 0.85, 0.86, 1.0, 0.14, 0.95, 0.12);
  dot(bone, 0.826, 0.9, 0.028);
  fill(bone, 0.93, 0.15, 1.04, 0.12, 1.05, 0.03, 0.93, 0.03);
  // neck
  fill(bone, 0.12, 0.36, 0.15, 0.44, 0.22, 0.4, 0.2, 0.3);
  // skull, tipped back to stare at the sky, jaw hanging open
  {
    const [sx, sy] = P(0.085, 0.56);
    g.fillStyle = bone;
    g.beginPath();
    g.ellipse(sx, sy, w * 0.068, w * 0.056, -0.5, 0, Math.PI * 2);
    g.fill();
  }
  fill(bone, 0.03, 0.42, 0.1, 0.3, 0.16, 0.36, 0.12, 0.44);
  dot(shade, 0.07, 0.6, 0.017);
  dot(shade, 0.105, 0.66, 0.012);
  fill(shade, 0.045, 0.5, 0.06, 0.47, 0.075, 0.5);
  // teeth line
  g.strokeStyle = shade;
  g.lineWidth = Math.max(1, w * 0.005);
  g.beginPath();
  g.moveTo(...P(0.035, 0.44));
  g.lineTo(...P(0.1, 0.36));
  g.stroke();
}
