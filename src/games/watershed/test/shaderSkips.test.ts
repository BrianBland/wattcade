import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { terrainMaterial } from '../render/terrainView';
import { WaterView } from '../render/waterView';

/** Splits a shader's main() into the text inside `if (weight > 0.0)` branches and the text that every pixel runs. */
function split(shader: string): { always: string; skipped: string[] } {
  const src = shader.slice(shader.indexOf('void main()')), skipped: string[] = [];
  let always = '', at = 0;
  for (const m of src.matchAll(/if \(\w+ > 0\.0\) /g)) {
    if (m.index < at) continue; // inside a branch already taken out
    always += src.slice(at, m.index);
    const from = m.index + m[0].length;
    let end = from, depth = 0;
    do { if (src[end] === '{') depth++; else if (src[end] === '}') depth--; end++; } while (depth > 0 || !'};'.includes(src[end - 1]));
    skipped.push(src.slice(from, end)); at = end;
  }
  return { always: always + src.slice(at), skipped };
}

/** Noise cells worked out by a piece of main(): four for each layered look-up, one for each plain one. */
const cells = (glsl: string) => 4 * (glsl.match(/wsFbm\(/g)?.length ?? 0) + (glsl.match(/wsNoise\(/g)?.length ?? 0);

const land = (maps: boolean) => {
  const t = () => new THREE.DataTexture();
  const m = terrainMaterial(maps ? { color: t(), normal: t(), rock: t() } : undefined);
  const { vertexShader, fragmentShader } = THREE.ShaderLib.standard, sh = { uniforms: {}, vertexShader, fragmentShader };
  m.onBeforeCompile(sh as unknown as THREE.WebGLProgramParametersWithUniforms, undefined as unknown as THREE.WebGLRenderer);
  return split(sh.fragmentShader);
};
const river = () => split((new WaterView(4, 4, (j) => j, (i) => i, new THREE.Vector3(0, 1, 0)).mesh.material as THREE.ShaderMaterial).fragmentShader);

describe('Watershed shaders', () => {
  it('works out noise only where it shows', () => {
    // the land's mottling (a layered look-up and a plain one) and its fine bump (four) show on every pixel
    for (const maps of [true, false]) expect(cells(land(maps).always)).toBe(9);
    // river bed, fresh cuts and rock, green patches, close-up grain and the second bump do not
    expect(cells(land(true).skipped.join())).toBe(16);
    // the river: no foam noise in calm, deep water
    expect(cells(river().always)).toBe(0);
    expect(cells(river().skipped.join())).toBe(8);
  });

  it('never samples a texture or takes a derivative in a skipped part, where GLSL leaves the result undefined', () => {
    for (const { skipped } of [land(true), land(false), river()]) {
      expect(skipped.length).toBeGreaterThan(1);
      expect(skipped.join()).not.toMatch(/texture|dFd|fwidth|getShadow/);
    }
  });
});
