// Art Lab feedback model: plain data shared by the viewer, the Vite middleware and the CLI (no DOM, no three).
// Feedback is an append-only log (feedback.jsonl next to the study); the latest verdict / attribute vote wins.

export type Verdict = 'love' | 'keep' | 'reject';
export type Author = 'human' | 'agent';

/** Everything needed to see what the reviewer saw when they wrote a note. */
export interface ViewState {
  mode: 'grid' | 'compare' | 'focus' | 'attrs';
  round?: number | 'all' | 'latest';
  a?: string;
  b?: string;
  split?: number;
  light?: string;
  exposure?: number;
  tone?: string;
  shadows?: boolean;
  bg?: string;
  pixelated?: boolean;
  layers?: Record<string, boolean>;
  camera?: { position: [number, number, number]; target: [number, number, number] };
  t?: number;
  paused?: boolean;
  /** Viewport the reviewer used, CSS px. */
  screen?: [number, number];
}

export interface Pin {
  /** 0..1 within the variant's tile/frame. */
  x: number;
  y: number;
  /** 3D: world-space hit point and the named part that was hit. */
  world?: [number, number, number];
  hit?: string;
}

export interface Entry {
  /** Hosted review revision on which this feedback was recorded. */
  revision?: string;
  id: string;
  at: string;
  author: Author;
  kind: 'comment' | 'verdict' | 'attr' | 'reply' | 'resolve';
  variant?: string;
  round?: number;
  text?: string;
  tags?: string[];
  verdict?: Verdict | null;
  attr?: { key: string; value: string; vote: 1 | -1 | 0 };
  pin?: Pin;
  view?: ViewState;
  /** reply/resolve: the entry it answers. */
  ref?: string;
  /** Agent entries: which agent/model wrote it (`sonnet`, `terra`…), for design jams with several agents. */
  by?: string;
}

/** Quick tags for one-thumb feedback on a phone. Free text is always allowed too. */
export const QUICK_TAGS = [
  'love this', 'wrong direction', 'washed out', 'too dark', 'too saturated', 'muddy colours', 'off palette',
  'silhouette unclear', 'too busy', 'too plain', 'wrong scale', 'reads poorly small', 'clashes with bg',
  'blends into bg', 'too realistic', 'too cartoony', 'stiff', 'perf worry',
] as const;

export const LIGHTS = ['studio', 'noon', 'golden', 'overcast', 'night', 'harsh', 'game'] as const;

let seq = 0;
export function newId(now = Date.now()): string {
  seq = (seq + 1) % 1296;
  return now.toString(36) + seq.toString(36).padStart(2, '0') + Math.floor(Math.random() * 1296).toString(36).padStart(2, '0');
}

export function parseLog(text: string): Entry[] {
  const out: Entry[] = [];
  for (const line of text.split('\n')) {
    const s = line.trim();
    if (!s) continue;
    try { out.push(JSON.parse(s) as Entry); } catch { /* a torn last line never blocks the rest */ }
  }
  return out;
}

/** The human's latest verdict per variant (null clears). Agent verdicts are advice: see `agentVerdicts`. */
export function verdicts(log: Entry[]): Map<string, Verdict> {
  const m = new Map<string, Verdict>();
  for (const e of log) if (e.kind === 'verdict' && e.variant && e.author !== 'agent') {
    if (e.verdict) m.set(e.variant, e.verdict); else m.delete(e.variant);
  }
  return m;
}

/** Latest vote per attribute value (`key=value`), across variants: you like/dislike the *quality*, not the variant. */
export function attrVotes(log: Entry[]): Map<string, { key: string; value: string; vote: 1 | -1; variant?: string }> {
  const m = new Map<string, { key: string; value: string; vote: 1 | -1; variant?: string }>();
  for (const e of log) if (e.kind === 'attr' && e.attr && e.author !== 'agent') {
    const k = `${e.attr.key}=${e.attr.value}`;
    if (e.attr.vote === 0) m.delete(k); else m.set(k, { key: e.attr.key, value: e.attr.value, vote: e.attr.vote, variant: e.variant });
  }
  return m;
}

/** Each agent's latest verdict per variant: variant → (agent → verdict). */
export function agentVerdicts(log: Entry[]): Map<string, Map<string, Verdict>> {
  const m = new Map<string, Map<string, Verdict>>();
  for (const e of log) if (e.kind === 'verdict' && e.variant && e.author === 'agent') {
    const by = e.by ?? 'agent', per = m.get(e.variant) ?? new Map<string, Verdict>();
    if (e.verdict) per.set(by, e.verdict); else per.delete(by);
    m.set(e.variant, per);
  }
  return m;
}

/** "♥2 ✓1 ✕1" for a variant's agent verdicts. */
export function tally(per: Map<string, Verdict> | undefined): string {
  if (!per?.size) return '';
  const n = (v: Verdict) => [...per.values()].filter((x) => x === v).length;
  return [n('love') ? `♥${n('love')}` : '', n('keep') ? `✓${n('keep')}` : '', n('reject') ? `✕${n('reject')}` : ''].filter(Boolean).join(' ');
}

export function resolvedIds(log: Entry[]): Set<string> {
  return new Set(log.filter((e) => e.kind === 'resolve' && e.ref).map((e) => e.ref!));
}

export function comments(log: Entry[]): Entry[] {
  return log.filter((e) => e.kind === 'comment');
}

export function repliesTo(log: Entry[], id: string): Entry[] {
  return log.filter((e) => (e.kind === 'reply' || e.kind === 'resolve') && e.ref === id);
}

/** Open = human comments nobody has resolved yet. */
export function openComments(log: Entry[]): Entry[] {
  const done = resolvedIds(log);
  return comments(log).filter((e) => e.author === 'human' && !done.has(e.id));
}

const f1 = (n: number) => (Math.round(n * 10) / 10).toString();

/** The view a note was written in, in words an agent can reproduce (and a URL query that restores it). */
export function describeView(v: ViewState | undefined): string {
  if (!v) return '';
  const parts: string[] = [];
  if (v.mode === 'compare') parts.push(`comparing ${v.a} | ${v.b}`);
  else if (v.mode !== 'focus') parts.push(`${v.mode} view`);
  if (v.light) parts.push(`${v.light} light`);
  if (v.exposure != null && v.exposure !== 1) parts.push(`exposure ${f1(v.exposure)}`);
  if (v.tone) parts.push(`${v.tone} tone map`);
  if (v.shadows === false) parts.push('no shadows');
  if (v.bg) parts.push(`${v.bg} backdrop`);
  const off = Object.entries(v.layers ?? {}).filter(([, on]) => !on).map(([k]) => k);
  if (off.length) parts.push(`hidden: ${off.join(', ')}`);
  if (v.camera) {
    const [px, py, pz] = v.camera.position, [tx, ty, tz] = v.camera.target;
    const dx = px - tx, dy = py - ty, dz = pz - tz, d = Math.hypot(dx, dy, dz) || 1;
    parts.push(`camera az ${Math.round((Math.atan2(dx, dz) * 180) / Math.PI)}° el ${Math.round((Math.asin(dy / d) * 180) / Math.PI)}° dist ${f1(d)}`);
  }
  if (v.t != null && v.paused) parts.push(`paused at t=${(Math.round(v.t * 100) / 100).toString()}s`);
  if (v.screen) parts.push(`${v.screen[0]}×${v.screen[1]} screen`);
  return parts.join(', ');
}

export function viewQuery(study: string, v: ViewState | undefined, variant?: string): string {
  const q = new URLSearchParams({ study });
  if (!v) { if (variant) { q.set('mode', 'focus'); q.set('a', variant); } return q.toString(); }
  q.set('mode', v.mode);
  if (v.round != null) q.set('round', String(v.round));
  if (v.pixelated != null) q.set('px', v.pixelated ? '1' : '0');
  const a = v.mode === 'focus' ? (variant ?? v.a) : v.a;
  if (a) q.set('a', a);
  if (v.b) q.set('b', v.b);
  if (v.split != null) q.set('split', f1(v.split));
  if (v.light) q.set('light', v.light);
  if (v.exposure != null) q.set('exp', f1(v.exposure));
  if (v.tone) q.set('tone', v.tone);
  if (v.shadows === false) q.set('shadows', '0');
  if (v.bg) q.set('bg', v.bg);
  const off = Object.entries(v.layers ?? {}).filter(([, on]) => !on).map(([k]) => k);
  if (off.length) q.set('hide', off.join(','));
  if (v.camera) q.set('cam', [...v.camera.position, ...v.camera.target].map(f1).join(','));
  if (v.paused && v.t != null) q.set('t', String(Math.round(v.t * 1000) / 1000));
  return q.toString();
}


/** How the reviewer usually looked: the most common value of each view setting across their entries (votes too). */
export function reviewConditions(log: Entry[]): ViewState | null {
  const views = log.filter((e) => e.author === 'human' && e.view).map((e) => e.view!);
  if (!views.length) return null;
  const common = <T>(pick: (v: ViewState) => T | undefined): T | undefined => {
    const n = new Map<string, { v: T; c: number }>();
    for (const v of views) { const x = pick(v); if (x === undefined) continue; const k = JSON.stringify(x); n.set(k, { v: x, c: (n.get(k)?.c ?? 0) + 1 }); }
    return [...n.values()].sort((a, b) => b.c - a.c)[0]?.v;
  };
  const out: ViewState = { mode: common((v) => v.mode) ?? 'grid' };
  const set = <K extends keyof ViewState>(k: K) => { const x = common((v) => v[k]); if (x !== undefined) out[k] = x as ViewState[K]; };
  (['light', 'exposure', 'tone', 'shadows', 'bg', 'pixelated', 'layers', 'screen'] as const).forEach(set);
  return out;
}

export interface StudyInfo {
  id: string;
  title?: string;
  rounds?: Array<{ n: number; brief: string }>;
  axes?: Array<{ key: string; label: string }>;
  variants?: Array<{ id: string; round: number; title: string; attrs: Record<string, string>; by?: string; notes?: string; tier?: 'sketch' | 'final'; from?: string | string[] }>;
  /** Studies whose settled direction this one must follow (e.g. a prop family following its hero asset). */
  anchors?: string[];
  markers?: Array<{ t: number; label: string }>;
}

/**
 * What the reviewer has settled on in a study, as constraints for another study (`anchors`): loved/kept variants with
 * their attributes, plus every 👍/👎 attribute vote.
 */
export function direction(log: Entry[], study: StudyInfo): string {
  const vs = verdicts(log), votes = attrVotes(log), out: string[] = [];
  const label = (k: string) => study.axes?.find((a) => a.key === k)?.label ?? k;
  for (const verdict of ['love', 'keep'] as const) for (const [id, v] of vs) if (v === verdict) {
    const x = study.variants?.find((q) => q.id === id);
    if (x) out.push(`- ${verdict === 'love' ? '♥ winner' : '✓ kept'} ${id} “${x.title}”: ${Object.entries(x.attrs).map(([k, val]) => `${label(k)} = ${val}`).join('; ')}${x.notes ? `. ${x.notes}` : ''}`);
  }
  for (const sign of [1, -1] as const) {
    const items = [...votes.values()].filter((v) => v.vote === sign);
    if (items.length) out.push(`- ${sign > 0 ? '👍 liked' : '👎 avoid'}: ${items.map((v) => `${label(v.key)} = “${v.value}”`).join('; ')}`);
  }
  return out.join('\n');
}

/** `3 calls · 1.2k tris`: a variant's measured cost (its own meshes, peak over the frames seen). */
export function fmtCost(c: { calls: number; tris: number }): string {
  return `${c.calls} call${c.calls === 1 ? '' : 's'} · ${c.tris >= 1000 ? `${(c.tris / 1000).toFixed(c.tris >= 10000 ? 0 : 1)}k` : c.tris} tris`;
}

/**
 * What has been tried, per axis: each distinct value with the variants that used it and how they fared (human verdict
 * first, else the agents' tally). The director reads it to aim the next sketch round at gaps instead of repeats.
 */
export function coverage(log: Entry[], study: StudyInfo): string {
  const vs = verdicts(log), av = agentVerdicts(log), out: string[] = [];
  const ICON: Record<Verdict, string> = { love: '♥', keep: '✓', reject: '✕' };
  const mark = (id: string) => { const h = vs.get(id); return h ? `${ICON[h]}` : tally(av.get(id)).replace(/ /g, ''); };
  for (const a of study.axes ?? []) {
    const byVal = new Map<string, string[]>();
    for (const v of study.variants ?? []) {
      const val = v.attrs?.[a.key]?.trim(); if (!val) continue;
      const k = val.toLowerCase(), m = mark(v.id);
      byVal.set(k, [...(byVal.get(k) ?? [val]), `${v.id}${m ? ` ${m}` : ''}`]);
    }
    if (!byVal.size) continue;
    out.push(`- **${a.label}** (${byVal.size} values):`);
    for (const [, [val, ...ids]] of byVal) out.push(`  - “${val}”: ${ids.join(', ')}`);
  }
  return out.join('\n');
}

/** Markdown digest for the next round: verdicts, attribute likes/dislikes, open notes with their exact view. */
export function digest(log: Entry[], study: StudyInfo, opts: { all?: boolean; base?: string; inherited?: Array<{ id: string; text: string }>; coverage?: boolean; style?: { from: string; text: string } } = {}): string {
  const vs = verdicts(log), votes = attrVotes(log), done = resolvedIds(log);
  const name = (id?: string) => {
    if (!id) return 'whole study';
    const v = study.variants?.find((x) => x.id === id);
    return v ? `${id} “${v.title}”${v.by ? ` (${v.by}${v.tier === 'sketch' ? ', sketch' : ''})` : v.tier === 'sketch' ? ' (sketch)' : ''}` : id;
  };
  const out: string[] = [`# Feedback: ${study.title ?? study.id}`, ''];
  const latest = Math.max(0, ...(study.variants ?? []).map((v) => v.round));
  if (latest) out.push(`Latest round: ${latest}. Variants: ${study.variants!.length}.`, '');
  const seen = reviewConditions(log);
  if (seen) out.push(`Reviewed as: ${[seen.pixelated ? 'pixelated' : '', describeView({ ...seen, mode: 'focus' })].filter(Boolean).join(', ')}. (\`capture\` uses this by default.)`, '');

  if (opts.style) out.push(`## Game style guide (from ${opts.style.from}; every variant must follow it)`, opts.style.text.trim(), '');
  for (const a of opts.inherited ?? []) {
    out.push(`## Settled direction to follow, from ${a.id}`, a.text || '(nothing settled there yet)', '');
  }
  out.push('## Verdicts');
  if (!vs.size) out.push('(none yet)');
  for (const verdict of ['love', 'keep', 'reject'] as const) {
    const ids = [...vs].filter(([, v]) => v === verdict).map(([id]) => name(id));
    if (ids.length) out.push(`- **${verdict}**: ${ids.join(', ')}`);
  }
  out.push('', '## Attribute votes (the qualities, independent of variant)');
  if (!votes.size) out.push('(none yet)');
  const label = (k: string) => study.axes?.find((a) => a.key === k)?.label ?? k;
  for (const sign of [1, -1] as const) {
    const items = [...votes.values()].filter((v) => v.vote === sign);
    if (items.length) out.push(`- ${sign > 0 ? '👍 want' : '👎 avoid'}: ${items.map((v) => `${label(v.key)} = “${v.value}”`).join('; ')}`);
  }
  const list = comments(log).filter((e) => opts.all || (e.author === 'human' && !done.has(e.id)));
  out.push('', `## ${opts.all ? 'All' : 'Open'} notes (${list.length})`);
  if (!list.length) out.push('(none)');
  for (const e of list) {
    const where = e.pin ? ` @ ${e.pin.hit ? `“${e.pin.hit}” ` : ''}(${f1(e.pin.x * 100)}%, ${f1(e.pin.y * 100)}%)` : '';
    const tags = e.tags?.length ? ` [${e.tags.join(', ')}]` : '';
    out.push(`- \`${e.id}\` **${name(e.variant)}**${where}${tags}: ${e.text ?? ''}`.trimEnd());
    const view = describeView(e.view);
    if (view) out.push(`  - seen in: ${view}`);
    if (opts.base) out.push(`  - open: ${opts.base}?${viewQuery(study.id, e.view, e.variant)}`);
    for (const r of repliesTo(log, e.id)) out.push(`  - ${r.kind === 'resolve' ? '✅' : '↳'} ${r.by ?? r.author}: ${r.text ?? ''}`);
  }
  if (opts.coverage) {
    const cov = coverage(log, study);
    if (cov) out.push('', '## Coverage (every value tried per axis; aim new work at the gaps)', cov);
  }
  // design jams: what the agents said about each other's work (advice; the human's verdicts above decide)
  const av = agentVerdicts(log), crit = comments(log).filter((e) => e.author === 'agent' && (opts.all || !done.has(e.id)));
  if (av.size || crit.length) {
    out.push('', '## Agent reviews (advice, not the reviewer\'s verdicts)');
    for (const [id, per] of av) if (per.size) out.push(`- ${name(id)}: ${tally(per)} (${[...per].map(([by, v]) => `${by} ${v}`).join(', ')})`);
    for (const e of crit) out.push(`- \`${e.id}\` ${e.by ?? 'agent'} on **${name(e.variant)}**: ${e.text ?? ''}`);
  }
  return out.join('\n') + '\n';
}
