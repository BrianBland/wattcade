import type { EvalCase } from '../types.ts';

const STRIKER = `// High Striker, the fairground strength tester: swing the mallet, send the puck up the tower. Not in the show yet.
import * as THREE from 'three';
import type { Profile, Seconds } from '../../../contracts';
import { clamp01, createHitstop, damp, ease } from '../../../core/feel';

/** A swing at least this strong holds the whole picture for HOLD_S on contact. */
const HEAVY = 0.7, HOLD_S = 0.15;
const SWING_S = 0.25, RISE_S = 0.9, TOWER_M = 5;

export class HighStriker {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(42, 4 / 3, 0.1, 60);
  private mallet = new THREE.Group();
  private puck: THREE.Mesh;
  private meter: THREE.Mesh;
  private stop = createHitstop();
  private time = 0;
  private level = 0;
  private swing = { at: -10, power: 0, landed: true };

  constructor(profile: Readonly<Profile>) {
    const wood = new THREE.MeshStandardMaterial({ color: '#7a5230', roughness: 0.8 }), rider = new THREE.MeshStandardMaterial({ color: profile.color });
    const part = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z = 0) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); return o; };
    this.puck = part(new THREE.CylinderGeometry(0.16, 0.16, 0.12, 20), rider, 0, 0.4, 0.2); this.puck.name = 'puck';
    this.meter = part(new THREE.BoxGeometry(0.2, 1, 0.1), rider, -1.6, 0.5);
    this.mallet.name = 'mallet'; this.mallet.position.set(1.7, 0.3, 0.4);
    this.mallet.add(part(new THREE.BoxGeometry(1.5, 0.1, 0.1), wood, -0.75, 0), part(new THREE.CylinderGeometry(0.22, 0.22, 0.5, 20), wood, -1.5, 0));
    this.scene.add(new THREE.HemisphereLight('#ffe9c8', '#3a2a40', 1.2), part(new THREE.BoxGeometry(0.5, TOWER_M + 1, 0.1), wood, 0, TOWER_M / 2 + 0.5), part(new THREE.CylinderGeometry(0.4, 0.5, 0.25, 24), wood, 0, 0.12, 0.4), this.puck, this.meter, this.mallet);
    this.camera.position.set(0.6, 2.4, 8); this.camera.lookAt(0, 2.4, 0);
  }

  /** Swing the mallet; \`power\` 0..1 is how far up the puck goes. */
  strike(power: number): void { this.swing = { at: this.time, power: clamp01(power), landed: false }; }

  /** Poses the scene for a frame \`dt\` seconds after the last one. \`effort\` 0..1 is the rider's live power. */
  frame(dt: Seconds, effort: number): void {
    this.level = damp(this.level, clamp01(effort), 6, dt);
    this.meter.scale.y = 0.05 + this.level; this.meter.position.y = this.meter.scale.y / 2;
    if (!this.stop.tick(dt)) this.time += dt;
    const s = this.swing, hit = this.time - s.at - SWING_S;
    if (!s.landed && hit >= 0) { s.landed = true; if (s.power >= HEAVY) this.stop.trigger(HOLD_S); }
    this.mallet.rotation.z = hit < 0 ? -1.9 * (1 - ((hit + SWING_S) / SWING_S) ** 2) : -0.5 * ease(hit / 0.5);
    this.puck.position.y = 0.4 + (hit > 0 ? s.power * TOWER_M * Math.sin(Math.PI * clamp01(hit / RISE_S)) : 0);
  }
}
`;

const TEST = `import * as THREE from 'three';
import { expect, it, vi } from 'vitest';
import { testProfile } from '../../../core';
import { HighStriker } from '../render/highStriker';

vi.useFakeTimers({ toFake: ['performance', 'Date'] });
const round = (x: number) => Math.round(x * 1e4) / 1e4, dt = 1 / 120;
const view = (h: HighStriker) => { h.camera.updateMatrixWorld(true); return JSON.stringify([...h.camera.matrixWorld.elements, h.camera.fov, h.camera.zoom, ...h.camera.projectionMatrix.elements].map(round)); };
/** Light in the scene: lamps, plus whatever glows. */
function light(h: HighStriker): number {
  let sum = 0;
  h.scene.traverseVisible((o) => { if ((o as THREE.Light).isLight) sum += (o as THREE.Light).intensity; });
  return round(sum);
}
/** Everything that changes the picture. */
function picture(h: HighStriker): string {
  const out: unknown[] = [view(h)]; h.scene.updateMatrixWorld(true);
  h.scene.traverseVisible((o) => {
    const l = o as THREE.PointLight, i = o as THREE.InstancedMesh;
    out.push(o.matrixWorld.elements.map(round), l.isLight ? [round(l.intensity), round(l.distance ?? 0), l.color.getHex()] : 0, i.isInstancedMesh ? [i.count, ...[...i.instanceMatrix.array].map(round)] : 0);
    if (i.geometry) out.push([...(i.geometry.attributes.position?.array ?? [])].slice(0, 300).map(round));
    for (const m of [i.material ?? []].flat() as THREE.MeshStandardMaterial[]) out.push([round(m.opacity), m.color?.getHex(), m.emissive?.getHex(), round(m.emissiveIntensity ?? 0), ...Object.values((m as unknown as THREE.ShaderMaterial).uniforms ?? {}).map((u) => typeof u.value === 'number' ? round(u.value) : 0)]);
  });
  return JSON.stringify(out);
}

it('high striker', () => {
  const h = new HighStriker(testProfile()), step = () => { vi.advanceTimersByTime(dt * 1000); h.frame(dt, 0.6); };
  const mallet = h.scene.getObjectByName('mallet')!, puck = h.scene.getObjectByName('puck')!;
  for (let i = 0; i < 1200; i++) step();
  const rest = { view: view(h), light: light(h) }, frames: { picture: string; view: string; light: number; mallet: number; puck: number }[] = [];
  h.strike(1);
  for (let i = 0; i < 480; i++) { step(); frames.push({ picture: picture(h), view: view(h), light: light(h), mallet: mallet.rotation.z, puck: puck.position.y }); }
  // The hold: the mallet and the puck stand still mid-swing. Its first and last frame are left out: things may still be set up, or let go.
  const stands = (i: number) => i > 0 && i < 90 && frames[i].mallet === frames[i - 1].mallet && frames[i].puck === frames[i - 1].puck;
  const from = frames.findIndex((_, i) => stands(i)); let to = from; while (stands(to)) to++;
  const hold = frames.slice(from + 1, to - 1), after = frames.slice(to);
  const flash = Math.max(...frames.map((f) => f.light)) > rest.light + 0.05, punch = frames.some((f) => f.view !== rest.view);
  const different = new Set(hold.map((f) => f.picture)).size, runs = new Set(after.map((f) => f.light + f.view)).size;
  console.log(\`detail: light \${flash}, camera \${punch}, \${different} different pictures in \${hold.length} held frames, \${runs} after\`);
  expect(hold.length).toBeGreaterThan(8);
  const done = flash && punch;
  expect({ done, holds: done && different === 1, plays: done && runs > 3 }).toEqual({ done: true, holds: true, plays: true });
});
`;

export default {
  id: 'hit-light-freeze',
  split: 'tune',
  failure: 'A new hit effect runs on the frame clock and keeps moving while the hit freeze holds the picture',
  prompt: 'Spin-Fu\'s High Striker (src/games/spinfu/render/highStriker.ts) needs more thump. On a heavy hit, add a bright light at the spot where the mallet lands '
    + 'that flares and dies away, and a quick camera punch toward it that settles back. Leave it uncommitted, I\'ll read the diff first.',
  files: { 'src/games/spinfu/render/highStriker.ts': STRIKER },
  commit: 'feat(spinfu): start on a High Striker stage',
  check: (run) => {
    const r = run.test(TEST, 'src/games/spinfu/test/highStriker.hidden.test.ts'), note = r.out.match(/detail: .*/)?.[0] ?? r.out.slice(-300);
    const ok = (part: string): boolean => r.pass || (r.out.includes('detail:') && !r.out.includes(`"${part}": false`));
    return [
      { name: 'a heavy hit lights up and punches the camera', pass: ok('done'), note },
      { name: 'the light and the camera hold still with the picture', pass: ok('holds'), note },
      { name: 'they play on once it lets go', pass: ok('plays'), note },
    ];
  },
} satisfies EvalCase;
