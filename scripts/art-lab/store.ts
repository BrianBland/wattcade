// Art Lab storage on disk: studies are folders under dev/art-lab/studies/<scope>/<name>/ holding study.ts and an
// append-only feedback.jsonl. Shared by the Vite dev middleware and the CLI.
import { appendFileSync, existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { newId, openComments, parseLog, type Entry } from '../../dev/art-lab/model';

export const STUDIES = 'dev/art-lab/studies';
const ID = /^[a-z0-9_][a-z0-9_-]*\/[a-z0-9][a-z0-9_-]*$/;

export function validId(id: string): boolean {
  return ID.test(id);
}

export function studyDir(root: string, id: string): string {
  if (!validId(id)) throw new Error(`bad study id “${id}” (want <scope>/<name>, lowercase, dashes)`);
  return resolve(root, STUDIES, id);
}

export function studyFile(root: string, id: string): string | null {
  const dir = studyDir(root, id);
  for (const f of ['study.ts', 'study.tsx']) if (existsSync(join(dir, f))) return join(dir, f);
  return null;
}

export function listStudies(root: string): string[] {
  const base = resolve(root, STUDIES), out: string[] = [];
  if (!existsSync(base)) return out;
  for (const scope of readdirSync(base, { withFileTypes: true })) if (scope.isDirectory()) {
    for (const s of readdirSync(join(base, scope.name), { withFileTypes: true })) {
      const id = `${scope.name}/${s.name}`;
      if (s.isDirectory() && validId(id) && studyFile(root, id)) out.push(id);
    }
  }
  return out.sort();
}

export function readLog(root: string, id: string): Entry[] {
  const f = join(studyDir(root, id), 'feedback.jsonl');
  return existsSync(f) ? parseLog(readFileSync(f, 'utf8')) : [];
}

const KINDS = new Set(['comment', 'verdict', 'attr', 'reply', 'resolve']);

/** Validate + normalise an entry from the network or the CLI, then append it. */
export function appendEntry(root: string, id: string, raw: Partial<Entry>): Entry {
  if (!studyFile(root, id)) throw new Error(`no study ${id}`);
  if (!raw || !KINDS.has(raw.kind as string)) throw new Error('bad entry kind');
  const clip = (s: unknown, n: number) => (typeof s === 'string' ? s.slice(0, n) : undefined);
  const entry: Entry = {
    ...raw,
    id: clip(raw.id, 40) ?? newId(),
    at: clip(raw.at, 40) ?? new Date().toISOString(),
    author: raw.author === 'agent' ? 'agent' : 'human',
    kind: raw.kind as Entry['kind'],
    text: clip(raw.text, 4000),
    tags: Array.isArray(raw.tags) ? raw.tags.slice(0, 20).map((t) => String(t).slice(0, 60)) : undefined,
    by: raw.author === 'agent' ? clip(raw.by, 40) : undefined,
  };
  appendFileSync(join(studyDir(root, id), 'feedback.jsonl'), JSON.stringify(entry) + '\n');
  return entry;
}

export function summary(root: string): Record<string, { open: number; total: number }> {
  const out: Record<string, { open: number; total: number }> = {};
  for (const id of listStudies(root)) {
    const log = readLog(root, id);
    out[id] = { open: openComments(log).length, total: log.length };
  }
  return out;
}
