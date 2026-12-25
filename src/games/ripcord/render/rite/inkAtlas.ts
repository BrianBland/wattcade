// RIPCORD v3 Rite: the ink FX atlas (`art/ink.png`, tools/ripcord-art/rite.py from Grok's 51-fx-ink sheet): slash1..3,
// splat1..2, feathers, ash, ring, pillar, crescent. Drawn like Blade's FX atlas (rig/fxAtlas.ts). Renderer-only (canvas).
import inkUrl from './art/ink.png';
import meta from './art/ink.json';
import { SpriteAtlas, type FxOpts } from '../rig/fxAtlas';

type InkName = keyof typeof meta.parts;
export const inkAtlas = new SpriteAtlas<InkName>(inkUrl, meta, 0.42, 160, true);

/** Draw an ink FX sprite with its pivot at (x, y) (stage art px); false while the atlas loads. */
export const drawInk = (g: CanvasRenderingContext2D, name: InkName, x: number, y: number, u: number, o?: FxOpts) => inkAtlas.draw(g, name, x, y, u, o);
