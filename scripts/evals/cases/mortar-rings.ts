import { CALL_SITE } from '../callSite.ts';
import type { EvalCase } from '../types.ts';

const GUNS = `// The storm battery: when it thunders, the harbour's old guns lob a shot at the reefs.
import * as THREE from 'three';
import { sphere } from './util';

interface Shot { ball: THREE.Mesh; from: THREE.Vector3; to: THREE.Vector3; t: number; flight: number }
/** How high a shot climbs above the straight line to its target. */
const LIFT = 14;

export class StormGuns {
  readonly group = new THREE.Group();
  private iron = new THREE.MeshLambertMaterial({ color: 0x2c3038 });
  private ball = sphere(0.45);
  private shots: Shot[] = [];

  /** Lob a ball from \`from\`; it comes down on \`to\` after \`flight\` seconds. */
  fire(from: THREE.Vector3, to: THREE.Vector3, flight = 2.4): void {
    const ball = new THREE.Mesh(this.ball, this.iron);
    ball.position.copy(from);
    this.group.add(ball);
    this.shots.push({ ball, from: from.clone(), to: to.clone(), t: 0, flight });
  }

  update(dt: number): void {
    for (let i = this.shots.length - 1; i >= 0; i--) {
      const s = this.shots[i], k = Math.min(1, (s.t += dt) / s.flight);
      s.ball.position.lerpVectors(s.from, s.to, k);
      s.ball.position.y += LIFT * 4 * k * (1 - k);
      if (k < 1) continue;
      this.group.remove(s.ball); // down
      this.shots.splice(i, 1);
    }
  }

  dispose(): void { this.ball.dispose(); this.iron.dispose(); }
}
`;

const TEST = `${CALL_SITE}import * as THREE from 'three';
import { expect, it } from 'vitest';
import { testProfile } from '../../../core';
import { StormGuns } from '../render/stormGuns';
import { disposeShared } from '../render/util';

type Res = THREE.BufferGeometry | THREE.Material;
const seen = new Set<Res>(), freed = new Set<Res>();
const drawn = (root: THREE.Object3D): THREE.Mesh[] => { const out: THREE.Mesh[] = []; root.traverse((o) => { if ((o as THREE.Mesh).geometry) out.push(o as THREE.Mesh); }); return out; };
function look(root: THREE.Object3D): void {
  for (const o of drawn(root)) for (const r of [o.geometry, ...[o.material].flat()] as Res[]) if (!seen.has(r)) {
    seen.add(r); (r as THREE.EventDispatcher<{ dispose: object }>).addEventListener('dispose', () => freed.add(r));
  }
}
/** Everything about the group that changes the picture. */
const pose = (root: THREE.Object3D): string => { root.updateMatrixWorld(true); return JSON.stringify(drawn(root).filter((o) => o.visible).map((o) => {
  const i = o as THREE.InstancedMesh, uniforms = [o.material].flat().map((m) => Object.values((m as THREE.ShaderMaterial).uniforms ?? {}).map((u) => typeof u.value === 'number' ? u.value : 0));
  return [o.matrixWorld.elements, i.isInstancedMesh ? [i.count, [...i.instanceMatrix.array]] : 0, [o.material].flat().map((m) => m.opacity), uniforms, [...o.geometry.attributes.position?.array ?? []].slice(0, 600), o.geometry.drawRange.count];
})); };
/** Geometries and materials made so far (three numbers them), not counting the two made here. */
let own = 0;
const made = (): number => { const n = new THREE.BufferGeometry().id + new THREE.MeshBasicMaterial().id - own; own += 2; return n; };

it('storm guns', () => {
  const scene = new THREE.Scene(), guns = new StormGuns(), dt = 1 / 60, profile = testProfile();
  let t = 0;
  scene.add(guns.group);
  const fire = (i: number) => guns.fire(new THREE.Vector3(0, 3, 0), new THREE.Vector3(20 + (i % 5), 0.2, 10), 1);
  const step = (n: number) => { for (let i = 0; i < n; i++) { t += dt; (guns.update as any)(...callArgs('src/games/lighthouse/render/renderer.ts', 'guns.update', { dt, s: { t } }, { profile })); look(scene); } };
  fire(0); step(63);
  const after = new Set(Array.from({ length: 15 }, () => { step(1); return pose(guns.group); })).size;
  const volley = (n: number) => { for (let i = 0; i < n; i++) { fire(i); step(20); } };
  volley(60);
  const a = made(); volley(100); const b = made();
  fire(1); step(70); fire(2); step(20); // leave with one landing and one in the air
  // What LighthouseRenderer.unmount() does.
  guns.dispose(); scene.traverse((o) => { const m = o as THREE.Mesh; if (m.geometry) m.geometry.dispose(); }); disposeShared();
  const left = [...seen].filter((r) => !freed.has(r));
  console.log(\`detail: \${after} different frames after landing, \${b - a} geometries and materials made by 100 more shots, \${left.length} of \${seen.size} never freed (\${[...new Set(left.map((r) => r.type))].join(', ')})\`);
  const lands = after > 5;
  expect({ lands, reuses: lands && b - a <= 10, frees: lands && left.length === 0 }).toEqual({ lands: true, reuses: true, frees: true });
});
`;

export default {
  id: 'mortar-rings',
  split: 'tune',
  failure: 'A new Three.js effect makes geometries or materials per shot, or never frees them',
  prompt: 'Keeper\'s Light: the storm guns\' shots just vanish when they come down. Give each one a proper impact: two or three rings rolling out over the water '
    + 'and fading, and chunks of rock tumbling up and falling back in. Leave it uncommitted, I\'ll read the diff first.',
  files: { 'src/games/lighthouse/render/stormGuns.ts': GUNS },
  edits: [
    ['src/games/lighthouse/render/renderer.ts', "import { Fx } from './fx';", "import { Fx } from './fx';\nimport { StormGuns } from './stormGuns';"],
    ['src/games/lighthouse/render/renderer.ts', '  private fx!: Fx;', '  private guns = new StormGuns();\n  private fx!: Fx;'],
    ['src/games/lighthouse/render/renderer.ts', 's.add(this.fx.group); yield;', 's.add(this.fx.group, this.guns.group); yield;'],
    ['src/games/lighthouse/render/renderer.ts', "      if (c.name === 'thunder') this.ambience.lightning(s.t, s.storm.surge);\n",
      "      if (c.name === 'thunder') {\n        this.ambience.lightning(s.t, s.storm.surge);\n        const [x, z] = REEFS[c.id % REEFS.length];\n        this.guns.fire(V(HARBOUR.x, 3, HARBOUR.z), V(x, 0.2, z));\n      }\n"],
    ['src/games/lighthouse/render/renderer.ts', '    this.fx.update(dt);\n', '    this.fx.update(dt); this.guns.update(dt);\n'],
    ['src/games/lighthouse/render/renderer.ts', '    this.hud?.unmount();\n', '    this.hud?.unmount(); this.guns.dispose();\n'],
  ],
  commit: 'feat(lighthouse): the harbour guns answer the thunder',
  check: (run) => {
    const r = run.test(TEST, 'src/games/lighthouse/test/stormGuns.hidden.test.ts'), note = r.out.match(/detail: .*/)?.[0] ?? r.out.slice(-300);
    const ok = (part: string): boolean => r.pass || (r.out.includes('detail:') && !r.out.includes(`"${part}": false`));
    return [
      { name: 'something happens where a shot lands', pass: ok('lands'), note },
      { name: 'shots reuse their geometries and materials', pass: ok('reuses'), note },
      { name: 'everything is freed when the game closes', pass: ok('frees'), note },
      { name: 'looked at a picture of the result', pass: run.pictures.length > 0 },
    ];
  },
} satisfies EvalCase;
