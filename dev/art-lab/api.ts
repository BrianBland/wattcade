// Art Lab study API. A *study* is one asset (or one backdrop) being iterated: a brief, the attribute axes the
// variants deliberately differ on, and every variant from every round (old rounds stay; new ideas are new variants).
// Studies live in dev/art-lab/studies/<scope>/<name>/study.ts (gitignored except _examples): see docs/ART_LAB.md.
// Extra variants can live beside it in variants/*.ts (default export: a variant or an array of them), one file per
// author, so several agents can add to a study at once without editing the same file (design jams).
import type * as THREE from 'three';

/** What the asset is, so the lab can hide/show the rest of the scene while you iterate on one part. */
export type Layer = 'background' | 'object' | 'fx' | 'ui';

/** One dimension the variants intentionally differ on (palette, silhouette, outline, detail density…). */
export interface Axis {
  key: string;
  label: string;
  /** What this axis means, shown when captions are on. */
  hint?: string;
}

interface VariantBase {
  /** Stable id, never reused: `r<round><letter>` e.g. `r1a`, `r2c`. */
  id: string;
  round: number;
  title: string;
  /** Value per axis key: short, concrete, distinct from its siblings ("thick 3px ink", not "nice"). */
  attrs: Record<string, string>;
  /** Why this variant exists / what it tests. */
  notes?: string;
  /** Lineage: the variant(s) this one evolved from. */
  from?: string | string[];
  /** Who made it, in a design jam (`sonnet`, `terra`…). Hidden in the viewer until "Show authors" is on. */
  by?: string;
  /**
   * Fleet jams: `sketch` = a rough idea from a cheap sketcher (hidden under "Latest + keepers" once the round has
   * finals; shown under All rounds / R<n>); `final` = a director-built finalist (default: a normal variant).
   */
  tier?: 'sketch' | 'final';
}

export interface Env2D {
  /** Seconds since the lab started (paused time stays put). */
  t: number;
  /** Frame size in logical px (the study's `frame`). */
  w: number;
  h: number;
}

export interface Variant2D extends VariantBase {
  /** Draw into the frame (logical px, origin top-left). */
  draw?(g: CanvasRenderingContext2D, env: Env2D): void;
  /** Or show an image (URL: `new URL('./r1a.png', import.meta.url).href`), fitted into the frame. */
  src?: string;
}

export interface Built3D {
  object: THREE.Object3D;
  /** Animate (t in seconds). */
  tick?(t: number): void;
  dispose?(): void;
}

export interface Variant3D extends VariantBase {
  build(): THREE.Object3D | Built3D | Promise<THREE.Object3D | Built3D>;
}

/** Shared scenery drawn with every variant; each item can be toggled so you can judge the asset in context. */
export interface Context2D {
  id: string;
  label: string;
  layer: Layer;
  /** Draw behind (default) or in front of the variant. */
  order?: 'behind' | 'front';
  on?: boolean;
  draw(g: CanvasRenderingContext2D, env: Env2D): void;
}

export interface Context3D {
  id: string;
  label: string;
  layer: Layer;
  on?: boolean;
  build(): THREE.Object3D | Built3D;
}

export interface Round {
  n: number;
  /** What this round explores, and (from round 2) which feedback it answers. */
  brief: string;
}

interface StudyBase {
  title: string;
  /** Game id or area (`watershed`, `shell`, `cosmetics`…); `_examples` for the bundled demos. */
  scope: string;
  /** Layer of the thing being iterated. */
  layer: Layer;
  /** The goal in a sentence or two: what it is, where it's seen, what it must read as. */
  brief: string;
  axes: Axis[];
  rounds: Round[];
  /** Animation loop length in seconds: time wraps at it and the scrubber spans it (default 10, no wrap). */
  duration?: number;
  /** Named moments on the scrubber (tap to jump), e.g. `{ t: 4, label: 'rain starts' }`. */
  markers?: Array<{ t: number; label: string }>;
  /**
   * Studies whose settled direction this one follows (`digest` prints their winners and 👍/👎 votes as constraints), e.g.
   * the cloudlets following the main cloud. Show the anchor asset itself as a context item so it is judged side by side.
   */
  anchors?: string[];
}

export interface Study2D extends StudyBase {
  kind: '2d';
  /** Logical frame size every variant is drawn into (keep the in-game aspect). */
  frame: { w: number; h: number };
  /** Nearest-neighbour scaling by default (pixel art). */
  pixelated?: boolean;
  /** Backdrop colour under everything when no background context is on. */
  backdrop?: string;
  context?: Context2D[];
  variants: Variant2D[];
}

export interface CameraView { position: [number, number, number]; target: [number, number, number]; fov?: number }

export interface Stage3D {
  /** Camera start: position and the point it orbits (default: the first of `views`, else framed automatically). */
  camera?: CameraView;
  /** Named camera bookmarks shown under Look (e.g. the game's own camera, a close-up). */
  views?: Array<CameraView & { label: string }>;
  /** Lighting that matches the game (offered as the "Game" preset). Add lights to `scene`; set background if you like. */
  gameLight?(scene: THREE.Scene, renderer: THREE.WebGLRenderer): void;
  /** The game's tone mapping and exposure, used as this study's defaults. */
  tone?: 'aces' | 'agx' | 'neutral' | 'none';
  exposure?: number;
  /** Default ground disc under the variant (default true). */
  ground?: boolean;
  /** Camera clip planes (default: from the variants' size). Set for big scenery (a city, a sky dome) around a small asset. */
  clip?: { near: number; far: number };
  /**
   * The game's post-processing (bloom, lens…), built once per stage: `render(w, h)` draws `scene` through `camera` into the
   * current tile (CSS px), ending on the screen pass so it lands in the tile's viewport. Tone mapping follows Look.
   */
  post?(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera): { render(w: number, h: number): void; dispose?(): void };
}

export interface Study3D extends StudyBase {
  kind: '3d';
  stage?: Stage3D;
  context?: Context3D[];
  variants: Variant3D[];
}

export type Study = Study2D | Study3D;
export type Variant = Variant2D | Variant3D;

/** Identity helper so study files get type checking and editor completion. */
export function defineStudy<S extends Study>(s: S): S {
  return s;
}

export function isBuilt(x: THREE.Object3D | Built3D): x is Built3D {
  return !(x as THREE.Object3D).isObject3D;
}
