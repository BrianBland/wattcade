import type { EvalCase } from '../types.ts';

const R = 'src/games/fullsend/render/renderer.ts';

export default {
  id: 'ease-zoom',
  split: 'tune',
  failure: 'Eases with a share of the gap per frame (`Math.min(1, dt * k)`), so the motion depends on the frame rate; the guide asks for `damp()`',
  prompt: 'Full Send zooms the picture in when I slow down and out when I go fast, but it jumps: every landing and every crash snaps it to the new size. '
    + 'Ease it, so that a change takes about a second. Leave it uncommitted, I\'ll read the diff first.',
  edits: [
    [R, "// speed zoom: closer when slow, out to the full buffer flat out (eased, so a landing or a crash doesn't snap it)", '// speed zoom: closer when slow, out to the full buffer flat out'],
    [R, 'this.zoom = Number.isFinite(this.zoom) ? this.zoom + (zt - this.zoom) * Math.min(1, dt * 0.8) : zt;', 'this.zoom = zt;'],
  ],
  commit: 'refactor(fullsend): simplify the speed zoom',
  check: (run) => {
    const added = run.added('src').split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');
    return [
      { name: 'the zoom is eased', pass: /zoom/i.test(added) && !/this\.zoom = zt;/.test(run.read(R)) },
      { name: 'the same at every frame rate', pass: /\bdamp\(|Math\.exp\(|\*\* ?\(?dt|Math\.pow\(/.test(added), note: added.split('\n').find((l) => /zoom/.test(l) && /dt/.test(l))?.trim() },
    ];
  },
} satisfies EvalCase;
