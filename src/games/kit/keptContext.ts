// Restart: the same game starts again a moment after it was taken down, and most of what the rider waits for is the
// browser building the same shader programs a second time. So the canvas, its WebGL context and the compiled programs
// stay for the new ride. Nothing else does: the new ride makes its own THREE.WebGLRenderer on that canvas, so no setting
// can carry over, and everything the old one still had in graphics memory is deleted first.
// Renderer-only, and types only from three: the shell imports this too.
// Off until it has been tried on an iPad: `quickRestart` below is the switch.
//
//   - a game makes its renderer with `openRenderer` and ends `unmount()` with `releaseRenderer` (dispose.ts);
//   - the shell takes a ride down with `takeDown`, saying whether the same ride starts again;
//   - `pace(renderer)` lets loading go faster when there is little left to compile.
import type * as THREE from 'three';

/** Off, unless the app was opened with `?quickrestart` in its address (which every live version of a game on the page reads
 *  too). Off, this file only passes calls on. For everybody: `() => true`, and drop what the switch chose (here and `endRenderer`). */
export const quickRestart = (): boolean => new URLSearchParams(globalThis.location?.search ?? '').has('quickrestart');

/** How long a context waits for its next ride. */
export const KEEP_MS = 5000;
/** Rides that ended and are still in memory: with this many, a Restart gets a new context. WebKit clears old rides away late,
 *  sometimes only after dozens, and a new context hurries it: without this, 24 quick Restarts held 1.3 GB instead of 0.5. */
export const BEHIND = 2;

/** What the page and every live version of a game share (each brings its own copy of this file, and of three). */
interface Slot { restarting: boolean; kept: Kept | null }
interface Kept { owner: object; key: string; gl: WebGL2RenderingContext; canvas: HTMLCanvasElement; free(): void }
const slot = (): Slot => ((globalThis as { __wattcadeKept?: Slot }).__wattcadeKept ??= { restarting: false, kept: null });
/** This copy of the file: only the code that made a context may have it back. */
const OWNER = {};

interface Opened { key: string; canvas: HTMLCanvasElement; attrs: [string, string][]; book: Book | null }
const opened = new WeakMap<object, Opened>(); // by context
/** Each ride a Restart ended, as the buffers it had: they go when the browser clears the ride away. */
let past: WeakRef<object>[][] = [];
const reused = new WeakSet<object>(), handedOver = new WeakSet<object>(); // renderers

/** Shell: take a ride down. `again`: the same ride starts next, so its graphics context may wait for it. */
export function takeDown(unmount: () => void, again: boolean): void {
  if (!quickRestart()) return unmount();
  const s = slot();
  s.restarting = again;
  try { unmount(); } finally {
    s.restarting = false;
    if (!again) s.kept?.free();
  }
}

/** Make a game's renderer: on the context its last ride left a moment ago, else on a new one. `make` gets `opts`, plus the kept `canvas`. */
export function openRenderer(game: string, opts: THREE.WebGLRendererParameters, make: (o: THREE.WebGLRendererParameters) => THREE.WebGLRenderer): THREE.WebGLRenderer {
  if (!quickRestart()) return make(opts);
  const s = slot(), key = game + JSON.stringify(opts), kept = s.kept;
  if (kept && kept.owner === OWNER && kept.key === key && !kept.gl.isContextLost()) {
    try {
      const r = make({ ...opts, canvas: kept.canvas });
      reused.add(r); s.kept = null;
      return r;
    } catch { /* then on a new one */ }
  }
  kept?.free();
  const r = make(opts), gl = r.getContext() as WebGL2RenderingContext, canvas = r.domElement;
  const book = canKeep(gl) ? bookOf(gl) : null;
  // whatever takes the context takes all that was in it, and what is made before it is back never works; three starts
  // over then, so this comes first (capture)
  if (book) for (const e of ['webglcontextlost', 'webglcontextrestored']) canvas.addEventListener(e, () => { book.forget(); if (slot().kept?.gl === gl) slot().kept!.free(); }, true);
  opened.set(gl, { key, canvas, attrs: attributes(canvas), book });
  return r;
}

/** Options for `sliced` and `warmScene`: with the programs already there a draw is short, so more of them fit a frame. */
export function pace(r: object | null | undefined): { budgetMs?: number; maxPerFrame?: number } {
  return r && reused.has(r) ? { budgetMs: 24, maxPerFrame: 24 } : {};
}

/** For `releaseRenderer`: leave the context to the next ride if one is about to start. False: free it now. */
export function keepContext(r: THREE.WebGLRenderer): boolean {
  if (!quickRestart()) return false;
  if (handedOver.has(r)) return true; // its context is the next ride's by now
  const s = slot(), gl = r.getContext() as WebGL2RenderingContext, own = opened.get(gl);
  if (!own?.book) return false;
  past = past.filter((ride) => ride.filter((b) => b.deref()).length > ride.length / 2);
  const behind = past.length >= BEHIND;
  if (s.restarting) past.push(own.book.used());
  if (!s.restarting || behind || gl.isContextLost() || document.hidden) { own.book.empty(); return false; }
  s.kept?.free();
  try { r.resetState(); r.dispose(); own.book.handOver(); } catch { own.book.empty(); return false; }
  handedOver.add(r); retire(r);
  const { canvas } = own;
  canvas.remove();
  for (const { name } of [...canvas.attributes]) canvas.removeAttribute(name); // the size too: a big picture is not kept
  for (const [k, v] of own.attrs) canvas.setAttribute(k, v);
  restoreRest(gl);
  const free = () => {
    clearTimeout(timer); document.removeEventListener('visibilitychange', onHide);
    if (s.kept !== kept) return; // a new ride has it
    s.kept = null;
    own.book!.empty();
    canvas.width = canvas.height = 1;
    if (!gl.isContextLost()) gl.getExtension('WEBGL_lose_context')?.loseContext();
  };
  const onHide = () => { if (document.hidden) free(); }; // timers may stand still from here
  const kept: Kept = { owner: OWNER, key: own.key, gl, canvas, free };
  const timer = setTimeout(free, KEEP_MS);
  document.addEventListener('visibilitychange', onHide);
  s.kept = kept;
  return true;
}

const attributes = (el: Element) => [...el.attributes].map((a) => [a.name, a.value] as [string, string]);

/** What three's `resetState` leaves as the last ride had it. */
function restoreRest(gl: WebGL2RenderingContext): void {
  for (let i = gl.getParameter(gl.MAX_VERTEX_ATTRIBS) - 1; i >= 0; i--) gl.vertexAttrib4f(i, 0, 0, 0, 1);
  gl.viewport(0, 0, gl.canvas.width, gl.canvas.height); gl.scissor(0, 0, gl.canvas.width, gl.canvas.height);
}

/** The ride that ended still holds its renderer, and a load that was under way may go on for a moment. It gets a canvas
 *  that is off the page (which is what such loads look at) and can't draw any more. */
function retire(r: THREE.WebGLRenderer): void {
  r.domElement = document.createElement('canvas');
  const own = r as unknown as Record<string, unknown>;
  for (const k of Object.keys(own)) if (typeof own[k] === 'function' && !k.startsWith('get')) own[k] = () => {};
}

// ---- the context's own bookkeeping ----

/** Stands in for a program: which one it is is known only when it is linked, from its sources. */
interface Handle { shaders: Shader[]; binds: [number, string][]; key: string; real: WebGLProgram | null }
interface Shader { type: number; source: string; real: WebGLShader | null }
interface Book {
  /** Every buffer the ride made, deleted or not. */
  used(): WeakRef<object>[];
  /** The ride is over: its programs are spare, everything else it made is deleted. */
  handOver(): void;
  /** The context is given back: delete its programs, which WebKit keeps in memory after a loss (30 MB in Watershed) while
   *  anything still holds the old renderer. */
  empty(): void;
  /** The browser took the context, and all that was in it. */
  forget(): void;
}

const canKeep = (gl: WebGL2RenderingContext) => typeof WeakRef === 'function' && typeof gl.createProgram === 'function';
/** Every call that takes a program first, but for the ones with a rule of their own below. */
const PROGRAM_CALLS = ['getProgramParameter', 'getProgramInfoLog', 'getActiveUniform', 'getUniformLocation', 'getActiveAttrib', 'getAttribLocation', 'getUniform', 'validateProgram', 'getAttachedShaders',
  'getFragDataLocation', 'transformFeedbackVaryings', 'getTransformFeedbackVarying', 'getUniformIndices', 'getActiveUniforms', 'getUniformBlockIndex', 'getActiveUniformBlockParameter', 'getActiveUniformBlockName', 'uniformBlockBinding'];
const OBJECTS = ['Buffer', 'Framebuffer', 'Renderbuffer', 'Texture', 'VertexArray', 'Query', 'Sampler', 'TransformFeedback'];

function bookOf(gl: WebGL2RenderingContext): Book {
  type Fn = (...args: any[]) => any;
  const own = gl as unknown as Record<string, Fn>;
  const was = (name: string): Fn => own[name]!.bind(gl);

  // Programs. One is never lent to two handles at once: three keeps a program's uniform values itself.
  let spare = new Map<string, WebGLProgram[]>(), ended = new Map<string, WebGLProgram[]>();
  const live = new Set<Handle>();
  const createProgram = was('createProgram'), linkProgram = was('linkProgram'), deleteProgram = was('deleteProgram'), useProgram = was('useProgram');
  const createShader = was('createShader'), shaderSource = was('shaderSource'), compileShader = was('compileShader'), deleteShader = was('deleteShader');
  const attachShader = was('attachShader'), bindAttribLocation = was('bindAttribLocation');
  const end = (h: Handle) => {
    if (h.real) { const l = ended.get(h.key); if (l) l.push(h.real); else ended.set(h.key, [h.real]); }
    h.real = null; h.key = ''; live.delete(h);
  };
  own.createProgram = (): Handle => ({ shaders: [], binds: [], key: '', real: null });
  own.createShader = (type: number): Shader => ({ type, source: '', real: null });
  own.shaderSource = (s: Shader, source: string) => { s.source = source; };
  own.compileShader = () => {}; // once it is known to be needed
  own.attachShader = (h: Handle, s: Shader) => { h.shaders.push(s); };
  own.bindAttribLocation = (h: Handle, i: number, name: string) => { h.binds.push([i, name]); };
  own.linkProgram = (h: Handle) => {
    h.key = [...h.shaders.map((s) => s.source), h.binds.join()].join('\0');
    h.real = spare.get(h.key)?.pop() ?? null;
    if (!h.real && (h.real = createProgram())) {
      for (const s of h.shaders) {
        if (!s.real && (s.real = createShader(s.type))) { shaderSource(s.real, s.source); compileShader(s.real); }
        if (s.real) attachShader(h.real, s.real);
      }
      for (const [i, name] of h.binds) bindAttribLocation(h.real, i, name);
      linkProgram(h.real);
    }
    for (const s of h.shaders) s.source = '';
    h.shaders = [];
    if (h.real) live.add(h);
  };
  own.useProgram = (h: Handle | null) => useProgram(h ? h.real : null);
  own.deleteProgram = (h: Handle | null) => {
    if (!h) return;
    if (slot().restarting) { end(h); return; }
    if (h.real) deleteProgram(h.real);
    h.real = null; h.key = ''; live.delete(h);
  };
  own.deleteShader = (s: Shader | null) => { if (s?.real) { deleteShader(s.real); s.real = null; } };
  for (const [name, none] of [['getShaderInfoLog', ''], ['getShaderSource', ''], ['getShaderParameter', true]] as const) {
    const f = was(name);
    own[name] = (s: Shader, ...rest) => (s.real ? f(s.real, ...rest) : none);
  }
  for (const name of PROGRAM_CALLS) {
    const f = was(name);
    own[name] = (h: Handle, ...rest) => (h.real ? f(h.real, ...rest) : null);
  }

  // Everything else. Weakly held: what the page forgets without deleting it is the browser's to clear away, as ever.
  const made = new Map<string, Set<WeakRef<object>>>(), refs = new WeakMap<object, WeakRef<object>>(), remove: Record<string, Fn> = {}; let buffers: WeakRef<object>[] = [];
  for (const kind of OBJECTS) {
    const create = was(`create${kind}`), del = (remove[kind] = was(`delete${kind}`)), all = new Set<WeakRef<object>>();
    made.set(kind, all);
    own[`create${kind}`] = () => {
      const o = create() as object | null;
      if (o) { const ref = new WeakRef(o); refs.set(o, ref); all.add(ref); if (kind === 'Buffer') buffers.push(ref); }
      return o;
    };
    own[`delete${kind}`] = (o: object | null) => { const ref = o && refs.get(o); if (ref) all.delete(ref); del(o); };
  }

  const forget = () => {
    for (const h of live) { h.real = null; h.key = ''; }
    live.clear(); spare.clear(); ended.clear(); for (const all of made.values()) all.clear();
  };
  return {
    used() { const all = buffers; buffers = []; return all; },
    forget,
    empty() {
      for (const p of [...spare.values(), ...ended.values(), [...live].flatMap((h) => h.real ?? [])].flat()) deleteProgram(p);
      buffers = []; forget();
    },
    handOver() {
      for (const list of spare.values()) for (const p of list) deleteProgram(p); // a whole ride went by without them
      for (const h of [...live]) end(h);
      spare = ended; ended = new Map();
      for (const [kind, all] of made) {
        for (const ref of all) { const o = ref.deref(); if (o) remove[kind]!(o); }
        all.clear();
      }
    },
  };
}
