// Tests only: a stand-in for a WebGL2 context, as much of one as three.js needs to draw. Constants are numbers; what is made is
// `alive` until it is deleted (made on a lost context: never, as in Chromium). Every context made is in `contexts`.
export interface FakeGl { alive: Record<string, Set<object>>; linked: number; lost: boolean; [k: string]: any }
export const contexts: FakeGl[] = [];
/** Stands in for `WeakRef`: what was watched stays until `collect()`, the browser clearing memory away. */
const gone = new WeakSet<object>(); let watched: object[] = [];
export class FakeRef { constructor(private o: object) { watched.push(o); } deref() { return gone.has(this.o) ? undefined : this.o; } }
export const collect = () => { for (const o of watched) gone.add(o); watched = []; };
export function fakeGl(canvas: HTMLCanvasElement): FakeGl {
  const names: string[] = [], alive: Record<string, Set<object>> = {};
  const gl: FakeGl = new Proxy({
    canvas, alive, linked: 0, lost: false, isContextLost: () => gl.lost, getContextAttributes: () => ({}), getSupportedExtensions: () => [], getProgramInfoLog: () => '', getShaderInfoLog: () => '',
    getExtension: (n: string) => (n === 'WEBGL_lose_context' ? { loseContext() { gl.lost = true; canvas.dispatchEvent(new Event('webglcontextlost')); } } : null),
    getShaderPrecisionFormat: () => ({ precision: 23, rangeMin: 127, rangeMax: 127 }), checkFramebufferStatus: () => gl.FRAMEBUFFER_COMPLETE,
    getParameter: (k: number) => { const n = names[k / 1000]!; return n.endsWith('VERSION') ? 'WebGL 2.0' : /BOX|VIEWPORT/.test(n) ? [0, 0, 1, 1] : n === 'MAX_VERTEX_ATTRIBS' ? 16 : n.startsWith('MAX') ? 4096 : 0; },
    linkProgram: () => { gl.linked++; }, useProgram: (p: object | null) => { if (p && !alive.Program?.has(p)) throw new Error('drew with a program that is gone'); },
    getProgramParameter: (_p: object, k: number) => (/ACTIVE/.test(names[k / 1000]!) ? 0 : true),
  } as Record<string, any>, { get: (t, k: string) => {
    if (k in t || typeof k !== 'string') return t[k];
    if (/^[A-Z][A-Z0-9_]+$/.test(k)) return (t[k] = 1000 * (names.push(k) - 1));
    const [, verb, kind] = /^(create|delete)(\w+)$/.exec(k) ?? [];
    if (verb === 'create') return (t[k] = () => { const o = {}, all = (alive[kind!] ??= new Set()); if (!gl.lost) all.add(o); return o; });
    if (verb === 'delete') return (t[k] = (o: object) => { alive[kind!]?.delete(o); });
    return (t[k] = () => ({}));
  } }) as FakeGl;
  contexts.push(gl);
  return gl;
}
