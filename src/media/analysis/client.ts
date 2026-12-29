import type { SongAnalysis } from '../types';
import type { BeatFeature } from './structure';
import type { SynthScore } from '../synth/score';
import type { WorkerReply, WorkerRequest } from './worker';

/** Talks to the analysis worker (one at a time, FIFO). */
let worker: Worker | null = null;
let nextId = 1;
const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void; progress?: (p: number, stage: string) => void }>();

function getWorker(): Worker {
  if (worker) return worker;
  worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = (e: MessageEvent<WorkerReply>) => {
    const m = e.data, p = pending.get(m.id); if (!p) return;
    if (m.kind === 'progress') p.progress?.(m.p, m.stage);
    else { pending.delete(m.id); if (m.kind === 'done') p.resolve(m.result); else p.reject(new Error(m.message)); }
  };
  worker.onerror = (e) => { for (const p of pending.values()) p.reject(new Error(e.message || 'analysis worker failed')); pending.clear(); worker = null; };
  return worker;
}

type Req = WorkerRequest extends infer R ? (R extends { id: number } ? Omit<R, 'id'> : never) : never;
function call<T>(req: Req, transfer: Transferable[], progress?: (p: number, stage: string) => void): Promise<T> {
  const w = getWorker();
  const id = nextId++;
  return new Promise<T>((resolve, reject) => {
    pending.set(id, { resolve: resolve as (v: unknown) => void, reject, progress });
    w.postMessage({ ...req, id }, transfer);
  });
}

export async function analyzeInWorker(pcm: Float32Array, sr: number, progress?: (p: number, stage: string) => void): Promise<SongAnalysis> {
  return call<SongAnalysis>({ kind: 'analyze', pcm, sr }, [pcm.buffer], progress);
}

/** A long song, part by part (`part` gives null after the last): only two of them are raw sound at the same time. */
export async function analyzePartsInWorker(part: (index: number) => Promise<Float32Array | null>, parts: number, sr: number, progress?: (p: number, stage: string) => void): Promise<SongAnalysis> {
  let heard: Promise<unknown> = Promise.resolve();
  for (let i = 0; ; i++) {
    const pcm = await part(i); await heard;
    if (!pcm) return call<SongAnalysis>({ kind: 'finish' }, [], progress);
    progress?.((0.55 * i) / parts, 'spectrum');
    heard = call({ kind: 'part', pcm, sr, first: i === 0 }, [pcm.buffer]); heard.catch(() => {}); // told at the next part
  }
}

export async function renderSynthWav(score: SynthScore, sr = 32000): Promise<Uint8Array> {
  return call<Uint8Array>({ kind: 'synth', score, sr }, []);
}

/** Rolling window: analysis plus compact per-beat features; the PCM is transferred and dropped (no audio retained). */
export async function analyzeWindowInWorker(pcm: Float32Array, sr: number, tempoHint?: number): Promise<{ analysis: SongAnalysis; beats: BeatFeature[] }> {
  return call({ kind: 'window', pcm, sr, tempoHint }, [pcm.buffer]);
}
