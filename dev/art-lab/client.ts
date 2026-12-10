// Browser side of the feedback log: the Vite dev middleware (scripts/art-lab/plugin.ts) appends to
// dev/art-lab/studies/<id>/feedback.jsonl. Writes that fail (server gone, phone offline) queue in localStorage
// and retry, so a note typed on a train isn't lost.
import type { Study, Variant } from './api';
import { newId, type Entry } from './model';

const API = '/__art-lab';
const revision = import.meta.env.ART_REVISION as string | undefined;
const QUEUE = 'art-lab:queue';
type Pending = { study: string; entry: Entry; revision?: string };

export const studyModules = import.meta.glob<{ default: Study }>('./studies/*/*/study.{ts,tsx}');

export function studyIds(): string[] {
  return Object.keys(studyModules).map(pathToId).sort();
}

export function pathToId(p: string): string {
  return p.replace(/^\.\/studies\//, '').replace(/\/study\.tsx?$/, '');
}

/** Extra variants beside a study, one file per author (design jams): `variants/<name>.ts`, default export one or many. */
const variantModules = import.meta.glob<{ default: Variant | Variant[] }>('./studies/*/*/variants/*.{ts,tsx}');

export async function loadStudy(id: string): Promise<Study | null> {
  const key = Object.keys(studyModules).find((k) => pathToId(k) === id);
  if (!key) return null;
  const study = (await studyModules[key]()).default;
  const files = Object.keys(variantModules).filter((k) => k.startsWith(`./studies/${id}/variants/`)).sort();
  if (!files.length) return study;
  const extra: Variant[] = [];
  for (const f of files) {
    // one broken file must not take the rest of the jam down with it
    try { const d = (await variantModules[f]()).default; extra.push(...(Array.isArray(d) ? d : [d])); } catch (e) { console.error(`art-lab: ${f}:`, e); }
  }
  const ids = new Set(study.variants.map((v) => v.id));
  const merged = [...study.variants, ...extra.filter((v) => v && !ids.has(v.id) && (ids.add(v.id), true))];
  merged.sort((a, b) => a.round - b.round);
  return { ...study, variants: merged } as Study;
}

function readQueue(): Pending[] {
  try { return JSON.parse(localStorage.getItem(QUEUE) ?? '[]'); } catch { return []; }
}
function writeQueue(q: Pending[]) {
  try { localStorage.setItem(QUEUE, JSON.stringify(q)); } catch { /* private mode: best effort */ }
}

export function queued(study?: string): Entry[] {
  return readQueue().filter((x) => !study || x.study === study).map((x) => x.entry);
}

async function send(study: string, entry: Entry, viewedRevision = revision): Promise<boolean> {
  try {
    const r = await fetch(`${API}/feedback`, { method: 'POST', redirect: 'error', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ study, entry, revision: viewedRevision }) });
    return r.ok && (await r.json()).id === entry.id;
  } catch { return false; }
}

export async function flushQueue(): Promise<number> {
  const sent = new Set<string>();
  for (const item of readQueue()) if (await send(item.study, item.entry, item.revision)) sent.add(item.entry.id);
  const left = readQueue().filter(item => !sent.has(item.entry.id));
  writeQueue(left);
  return left.length;
}

export async function post(study: string, e: Omit<Entry, 'id' | 'at' | 'author'> & { author?: Entry['author'] }): Promise<Entry> {
  const entry: Entry = { id: newId(), at: new Date().toISOString(), author: 'human', ...e };
  await flushQueue();
  if (!(await send(study, entry))) writeQueue([...readQueue(), { study, entry, revision }]);
  return entry;
}

export async function fetchLog(study: string): Promise<Entry[]> {
  try {
    const r = await fetch(`${API}/feedback?study=${encodeURIComponent(study)}`);
    const server: Entry[] = r.ok ? await r.json() : [];
    const have = new Set(server.map((e) => e.id));
    return [...server, ...queued(study).filter((e) => !have.has(e.id))];
  } catch { return queued(study); }
}

export async function fetchSummary(): Promise<Record<string, { open: number; total: number }>> {
  try { const r = await fetch(`${API}/studies`); return r.ok ? await r.json() : {}; } catch { return {}; }
}

/** Called when anyone (phone, desktop, an agent via the CLI) appends to a study's log. */
export function onLogChange(cb: (study: string) => void): () => void {
  if (revision) {
    const study = new URLSearchParams(location.search).get('study');
    const timer = setInterval(() => { if (study && !document.hidden) cb(study); }, 8000);
    return () => clearInterval(timer);
  }
  const h = (d: { study: string }) => cb(d.study);
  import.meta.hot?.on('art-lab:feedback', h);
  return () => import.meta.hot?.off('art-lab:feedback', h);
}
