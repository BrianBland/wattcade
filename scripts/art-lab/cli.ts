// Art Lab CLI (npm run art -- <command>): the agent/human side of the iteration loop. See docs/ART_LAB.md.
//   serve                         dev server on the LAN (phone) + study links
//   list                          studies with open-note counts
//   new <scope>/<name> --kind 2d|3d [--layer object|background|fx|ui] [--title "…"]
//   digest <id> [--all] [--coverage] [--json]  feedback since last round: verdicts, attribute votes, open notes with
//                                 their view; --coverage adds every value tried per axis (for aiming sketch rounds)
//   reply <id> <noteId> <text>    agent reply on a note (shows live on the phone)
//   resolve <id> <noteId> <text>  mark a note addressed ("r3b lowers albedo to 0.6 for harsh light")
//   note <id> <variant|-> <text>  agent critique of a variant (design jams); reply/resolve/note/vote take --by <agent>
//   vote <id> <variant> love|keep|reject|clear --by <agent>   agent verdict: advice, kept apart from the human's
//   jam <id> --agents a,b,c [--round n] [--count 2|4] [--phase sketch|review|build] [--directions dirs.json]
//                                 writes one self-contained brief per agent to <study>/jam/ (see docs "Design jams");
//                                 dirs.json = { agent: "the director's assignment" } for fleet sketch rounds
//   capture <id> [--each] [--mode grid|compare|focus] [--variants r2a,r2b] [--light noon,harsh] [--times 0,2.5]
//           [--size phone|tablet|desktop|WxH] [--sheet] [--fresh]
//                                 headless screenshots into .cache/art-lab/<id>/ for self-review (prints paths);
//                                 defaults to how the reviewer looked and to the study's markers; --sheet adds a contact sheet
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describeView, digest, direction, fmtCost, reviewConditions, type StudyInfo } from '../../dev/art-lab/model';
import { appendEntry, listStudies, readLog, studyDir, studyFile, summary } from './store';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const [cmd, ...rest] = process.argv.slice(2);
const flags: Record<string, string | true> = {}, args: string[] = [];
for (let i = 0; i < rest.length; i++) {
  const a = rest[i];
  if (a.startsWith('--')) { const k = a.slice(2), v = rest[i + 1]; if (v && !v.startsWith('--')) { flags[k] = v; i++; } else flags[k] = true; }
  else args.push(a);
}
const str = (k: string, d = '') => (typeof flags[k] === 'string' ? (flags[k] as string) : d);
const die = (m: string): never => { console.error(m); process.exit(1); };
const need = (id?: string) => { if (!id || !studyFile(ROOT, id)) die(`No study “${id ?? ''}”. Studies: ${listStudies(ROOT).join(', ') || '(none)'}`); return id!; };

async function info(id: string): Promise<StudyInfo> {
  try {
    const mod = await import(pathToFileURL(studyFile(ROOT, id)!).href);
    const s = mod.default, all = [...s.variants];
    const vdir = join(studyDir(ROOT, id), 'variants');
    if (existsSync(vdir)) for (const f of readdirSync(vdir).filter((x) => /\.tsx?$/.test(x)).sort()) {
      try { const d = (await import(pathToFileURL(join(vdir, f)).href)).default; all.push(...(Array.isArray(d) ? d : [d])); }
      catch (e) { console.error(`(variants/${f} failed to load: ${(e as Error).message.split('\n')[0]})`); }
    }
    return { id, title: s.title, rounds: s.rounds, axes: s.axes, anchors: s.anchors, markers: s.markers,
      variants: all.map((v: any) => ({ id: v.id, round: v.round, title: v.title, attrs: v.attrs, by: v.by, notes: v.notes, tier: v.tier, from: v.from })) };
  } catch (e) {
    console.error(`(could not load ${id}/study.ts in Node for titles: ${(e as Error).message.split('\n')[0]})`);
    return { id };
  }
}

function lanUrls(port: number): string[] {
  const out = [`http://localhost:${port}`];
  for (const list of Object.values(networkInterfaces())) for (const n of list ?? []) if (n.family === 'IPv4' && !n.internal) out.push(`http://${n.address}:${port}`);
  return out;
}

async function startVite(opts: { host?: boolean; port?: number; quiet?: boolean }) {
  const { createServer } = await import('vite');
  const server = await createServer({ root: ROOT, configFile: join(ROOT, 'vite.config.ts'), logLevel: opts.quiet ? 'error' : 'info', server: { host: opts.host, port: opts.port, strictPort: false, ...(opts.quiet ? { hmr: false } : {}) } });
  await server.listen();
  const addr = server.httpServer!.address();
  return { server, port: typeof addr === 'object' && addr ? addr.port : opts.port ?? 5173 };
}

const TEMPLATE_3D = (scope: string, title: string, layer: string) => `// Art Lab study (gitignored scratch unless you \`git add -f\`). Guide: docs/ART_LAB.md
import * as THREE from 'three';
import { defineStudy } from '../../../api';

export default defineStudy({
  kind: '3d',
  scope: '${scope}',
  title: '${title}',
  layer: '${layer}',
  brief: 'TODO: what it is, where the rider sees it (distance, motion, lighting), what it must read as.',
  axes: [
    { key: 'form', label: 'Form', hint: 'silhouette & proportions' },
    { key: 'finish', label: 'Finish', hint: 'material / shading treatment' },
    { key: 'palette', label: 'Palette' },
  ],
  rounds: [{ n: 1, brief: 'Spread: deliberately different forms and finishes.' }],
  stage: {
    // gameLight(scene) { /* copy the game's sun/hemi/fog here so the "Game" preset matches the ride */ },
  },
  context: [
    // { id: 'neighbour', label: 'Nearby prop', layer: 'object', build: () => new THREE.Mesh(...) },
  ],
  variants: [
    { id: 'r1a', round: 1, title: 'Chunky', attrs: { form: 'squat, rounded', finish: 'flat matte', palette: 'warm earth' },
      build: () => new THREE.Mesh(new THREE.SphereGeometry(0.8, 32, 16), new THREE.MeshStandardMaterial({ color: 0xb5733a, roughness: 1 })) },
    { id: 'r1b', round: 1, title: 'Tall', attrs: { form: 'tall, tapered', finish: 'glossy', palette: 'cool teal' },
      build: () => new THREE.Mesh(new THREE.ConeGeometry(0.6, 2, 24), new THREE.MeshStandardMaterial({ color: 0x2a9d8f, roughness: 0.3 })) },
    { id: 'r1c', round: 1, title: 'Blocky', attrs: { form: 'hard-edged block', finish: 'toon 3-band', palette: 'saturated primaries' },
      build: () => new THREE.Mesh(new THREE.BoxGeometry(1.2, 1.2, 1.2), new THREE.MeshToonMaterial({ color: 0xe63946 })) },
  ],
});
`;

const TEMPLATE_2D = (scope: string, title: string, layer: string) => `// Art Lab study (gitignored scratch unless you \`git add -f\`). Guide: docs/ART_LAB.md
import { defineStudy } from '../../../api';

export default defineStudy({
  kind: '2d',
  scope: '${scope}',
  title: '${title}',
  layer: '${layer}',
  brief: 'TODO: what it is, where the rider sees it (size on screen, motion, what sits around it), what it must read as.',
  frame: { w: 320, h: 180 },   // logical px, the in-game aspect
  pixelated: false,
  axes: [
    { key: 'shape', label: 'Shape language' },
    { key: 'palette', label: 'Palette' },
    { key: 'line', label: 'Linework' },
  ],
  rounds: [{ n: 1, brief: 'Spread: deliberately different shape language, palette and linework.' }],
  context: [
    // { id: 'sky', label: 'Game sky', layer: 'background', draw: (g, { w, h }) => { … } },
    // { id: 'hud', label: 'HUD band', layer: 'ui', order: 'front', draw: (g, { w, h }) => { g.fillStyle = '#0008'; g.fillRect(0, h - 24, w, 24); } },
  ],
  variants: [
    { id: 'r1a', round: 1, title: 'Round & soft', attrs: { shape: 'circles, soft', palette: 'pastel', line: 'none' },
      draw: (g, { w, h, t }) => { g.fillStyle = '#f7a8b8'; g.beginPath(); g.arc(w / 2, h / 2 + Math.sin(t * 3) * 4, 40, 0, Math.PI * 2); g.fill(); } },
    { id: 'r1b', round: 1, title: 'Angular', attrs: { shape: 'triangles, sharp', palette: 'high-contrast', line: '2px ink' },
      draw: (g, { w, h }) => { g.fillStyle = '#ffd60a'; g.strokeStyle = '#111'; g.lineWidth = 2; g.beginPath(); g.moveTo(w / 2, h / 2 - 45); g.lineTo(w / 2 + 45, h / 2 + 35); g.lineTo(w / 2 - 45, h / 2 + 35); g.closePath(); g.fill(); g.stroke(); } },
    // raster art: { id: 'r1c', round: 1, title: '…', attrs: {…}, src: new URL('./r1c.png', import.meta.url).href },
  ],
});
`;

async function main() {
  switch (cmd) {
    case 'list': {
      const s = summary(ROOT);
      for (const id of listStudies(ROOT)) console.log(`${id.padEnd(36)} ${s[id].open} open / ${s[id].total} entries`);
      if (!listStudies(ROOT).length) console.log('No studies. npm run art -- new <scope>/<name> --kind 2d|3d');
      return;
    }
    case 'new': {
      const id = args[0] ?? die('usage: new <scope>/<name> --kind 2d|3d [--layer object] [--title "…"]');
      const dir = studyDir(ROOT, id);
      if (existsSync(dir)) die(`${dir} exists`);
      const kind = str('kind', '3d'), layer = str('layer', 'object'), [scope, name] = id.split('/');
      const title = str('title', name.replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase()));
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'study.ts'), (kind === '2d' ? TEMPLATE_2D : TEMPLATE_3D)(scope, title.replace(/'/g, "\\'"), layer));
      console.log(`Created ${join(dir, 'study.ts')}\nOpen: /dev/art-lab.html?study=${id}`);
      return;
    }
    case 'digest': {
      const id = need(args[0]), study = await info(id), log = readLog(ROOT, id);
      if (flags.json) { console.log(JSON.stringify({ study, log }, null, 1)); return; }
      console.log(digest(log, study, { all: !!flags.all, base: str('base', '/dev/art-lab.html'), inherited: await inherited(study), coverage: !!flags.coverage, style: styleGuide(id) }));
      return;
    }
    case 'note': {
      const id = need(args[0]), variant = args[1] ?? die('usage: note <study> <variant|-> <text> --by <agent>');
      const e = appendEntry(ROOT, id, { kind: 'comment', author: 'agent', by: str('by') || undefined, variant: variant === '-' ? undefined : variant, text: args.slice(2).join(' ') });
      console.log(`note ${e.id}`);
      return;
    }
    case 'vote': {
      const id = need(args[0]), [variant, v] = [args[1], args[2]];
      if (!variant || !['love', 'keep', 'reject', 'clear'].includes(v)) die('usage: vote <study> <variant> love|keep|reject|clear --by <agent>');
      appendEntry(ROOT, id, { kind: 'verdict', author: 'agent', by: str('by') || undefined, variant, verdict: v === 'clear' ? null : (v as 'love') });
      console.log(`${str('by') || 'agent'}: ${variant} ${v}`);
      return;
    }
    case 'jam': return jam(need(args[0]));
    case 'reply': case 'resolve': {
      const id = need(args[0]), ref = args[1] ?? die(`usage: ${cmd} <study> <noteId> <text>`);
      const target = readLog(ROOT, id).find((e) => e.id === ref) ?? die(`no note ${ref} in ${id}`);
      const e = appendEntry(ROOT, id, { kind: cmd, author: 'agent', by: str('by') || undefined, ref, variant: target.variant, text: args.slice(2).join(' ') || (cmd === 'resolve' ? 'resolved' : '') });
      console.log(`${cmd} ${e.id} → ${ref}`);
      return;
    }
    case 'serve': {
      const { port } = await startVite({ host: true, port: Number(str('port', '5173')) });
      const ids = listStudies(ROOT);
      console.log('\nArt Lab:');
      for (const u of lanUrls(port)) console.log(`  ${u}/dev/art-lab.html`);
      if (ids.length) console.log(`  studies: ${ids.map((i) => `?study=${i}`).join('  ')}`);
      console.log('  Off-LAN: use Tailscale (private). Avoid public tunnels: this dev server takes unauthenticated writes.\n');
      return; // keep running
    }
    case 'capture': return capture(need(args[0]));
    default:
      console.log(readHelp());
  }
}

function readHelp(): string {
  return `npm run art -- <serve|list|new|digest|reply|resolve|note|vote|jam|capture> …  (see scripts/art-lab/cli.ts header and docs/ART_LAB.md)`;
}

/**
 * The game-wide style guide: the "## Art direction" section of src/games/<scope>/NOTES.md (tracked, kept up to date as
 * assets are chosen), so every study in a game follows the same rules without listing each settled study as an anchor.
 */
function styleGuide(id: string): { from: string; text: string } | undefined {
  const file = join(ROOT, 'src/games', id.split('/')[0], 'NOTES.md');
  if (!existsSync(file)) return undefined;
  const m = /^## Art direction\n([\s\S]*?)(?=^## |(?![\s\S]))/m.exec(readFileSync(file, 'utf8'));
  return m?.[1].trim() ? { from: file.replace(ROOT + '/', ''), text: m[1] } : undefined;
}

async function inherited(study: StudyInfo): Promise<Array<{ id: string; text: string }>> {
  const out: Array<{ id: string; text: string }> = [];
  for (const a of study.anchors ?? []) if (studyFile(ROOT, a)) out.push({ id: a, text: direction(readLog(ROOT, a), await info(a)) });
  return out;
}

async function runningServer(id: string): Promise<string> {
  const port = str('port', '5173');
  try {
    const r = await fetch(`http://localhost:${port}/__art-lab/studies`, { signal: AbortSignal.timeout(1500) });
    if (r.ok && id in (await r.json())) return `http://localhost:${port}`;
  } catch { /* none running */ }
  return '';
}

/**
 * Design jam: one self-contained brief per agent, written to <study>/jam/<agent>-r<n>-<phase>.md. Each agent owns
 * variants/<agent>.ts (no shared edits), tags its work and entries with --by, and reviews the others' work.
 * Fleet jams: a director (the strong model) writes dirs.json assigning each cheap sketcher a different corner of the
 * design space, sketchers make rough `tier: 'sketch'` variants, cheap reviewers triage them, and the director builds
 * the finals (see docs/ART_LAB.md "Fleet jams").
 */
async function jam(id: string) {
  const agents = str('agents').split(',').filter(Boolean);
  if (!agents.length) die('usage: jam <study> --agents a,b,c [--round n] [--count 2] [--phase sketch|review|build] [--directions dirs.json]');
  const study = await info(id), log = readLog(ROOT, id);
  const round = Number(str('round', String(Math.max(0, ...(study.variants ?? []).map((v) => v.round)) + 1)));
  const phase = str('phase', 'build'), sketch = phase === 'sketch';
  const count = Number(str('count', sketch ? '4' : '2'));
  const dirs: Record<string, string> = str('directions') ? JSON.parse(readFileSync(resolve(str('directions')), 'utf8')) : {};
  const letters = new Map<string, string>();
  for (const a of agents) { let c = a[0].toLowerCase(), k = 1; while ([...letters.values()].includes(c)) c = a[k++]?.toLowerCase() ?? String(k); letters.set(a, c); }
  const dir = studyDir(ROOT, id), rel = (p: string) => p.replace(ROOT + '/', '');
  const fb = digest(log, study, { base: '/dev/art-lab.html', inherited: await inherited(study), coverage: true, style: styleGuide(id) });
  const roundVariants = (study.variants ?? []).filter((v) => v.round === round);
  const sketchRound = roundVariants.some((v) => v.tier === 'sketch');
  mkdirSync(join(dir, 'jam'), { recursive: true });
  for (const a of agents) {
    const L = letters.get(a)!, ids = Array.from({ length: count }, (_, k) => `r${round}${L}${k + 1}`);
    const others = agents.filter((x) => x !== a);
    const assignment = dirs[a] ?? dirs['*'];
    const common = `You are **${a}**, one of ${agents.length} agents (${agents.join(', ')}) in an Art Lab design jam on \`${id}\`, round ${round}.
The human reviews at the end; until then the agents iterate on their own. Work only through the files and commands below.

Read first: \`docs/ART_LAB.md\` (Concepts, Design jams), \`dev/art-lab/api.ts\`, the study \`${rel(studyFile(ROOT, id)!)}\`
(brief, axes, stage/lights/camera views, context items, helpers you may import) and the game code it references.

## Feedback so far
${fb}`;
    const fileRules = `Write ONLY \`${rel(join(dir, 'variants', `${a}.ts`))}\` (create it, or append to its default-exported array; never edit or delete
   earlier rounds, the study file, other agents' files, game code, or feedback.jsonl; no git).
   \`import type { Variant3D } from '../../../../api'\` (or Variant2D) and \`export default [ … ] satisfies Variant3D[]\`.
   Use what the study file (and a scope kit.ts) exports, import game code read-only, and keep your own helpers in your file.
   Other agents write their own files at the same time: a typecheck error in someone else's file is not yours to fix.`;
    const captureCmd = `npm run art -- capture ${id} --each --variants ${ids.join(',')} --sheet`;
    const build = `## Your job (build)
1. ${fileRules}
2. Make ${count} variants: ids ${ids.map((x) => `\`${x}\``).join(', ')}, \`round: ${round}\`, \`by: '${a}'\`, a concrete value for EVERY axis in
   \`attrs\`, and \`notes\` saying what it tests.${round > 1 ? ` Set \`from\` (any agent's ids) and say which feedback or agent note it answers.
   Build on the strongest ideas from any agent; drop what was rejected or voted 👎.` : ''}
   Your variants must differ from each other on at least one axis, and must honour the settled direction and 👎 votes above.
3. \`npx tsc --noEmit -p .\` (fix errors in your file only).
4. Self-review: \`${captureCmd}\` (add \`--times a,b\` for animated moments,
   \`--query view=<camera view label>\` for a named camera, \`--light game,harsh\`), then Read the sheet PNG. Judge it from the game's
   camera at game size: silhouette, legibility against sky and ground, cohesion with the anchor/context, and the measured
   cost the capture prints. Fix and recapture until you would show it to an art director.
5. Reply with: each id, one line on its idea, its measured cost, the sheet path.`;
    const sketchJob = `## Your job (sketch: breadth, not polish)
You are one of several fast sketchers. A director picks the strongest ideas from all sketches and builds the finals, so
your value is **range**: ideas nobody else would try, made just well enough to judge from the game camera.
${assignment ? `\n**Your assignment from the director:** ${assignment}\nStay inside it, but push it further than feels safe.\n` : '\nPick corners of the design space the Coverage list above has not tried.\n'}
1. ${fileRules}
2. Make ${count} rough sketches: ids ${ids.map((x) => `\`${x}\``).join(', ')}, \`round: ${round}\`, \`by: '${a}'\`, \`tier: 'sketch'\`, a concrete value for
   EVERY axis in \`attrs\`, and one-line \`notes\` naming the idea. Each sketch must differ from your other sketches AND from
   every variant in Coverage on at least two axes. Honour the settled direction and 👎 votes. Rough is fine (no tuning
   passes); broken, invisible or off-camera is not.
3. \`npx tsc --noEmit -p .\` (fix errors in your file only).
4. One self-review: \`${captureCmd}\`, Read the sheet, fix only what fails to read
   (invisible, clipped, off-camera, errors). Keep it under ~15 minutes total.
5. Reply with: each id, one line on its idea, its measured cost, the sheet path.`;
    const review = `## Your job (review round ${round}${sketchRound ? ': triage sketches for the director' : ''})
1. Capture this round: \`npm run art -- capture ${id} --each --round ${round} --sheet\` plus any views/times that matter, and Read the sheets.
   The capture prints each variant's measured cost (draw calls, triangles); use those numbers, not guesses.
   Look at every variant from ${others.join(', ')} (not your own).
2. For each of their round-${round} variants: \`npm run art -- vote ${id} <variant> love|keep|reject --by ${a}\` (love at most one
   per agent's set; reject what breaks the brief or the settled direction), and \`npm run art -- note ${id} <variant> "<concrete
   critique: what reads, what doesn't, what to change, at which view/time>" --by ${a}\`. Be specific and visual; no praise padding.${sketchRound ? `
   These are rough sketches: judge the IDEA. Name the one part worth keeping (a silhouette, a motion, a catch beat, a
   palette move) even on sketches you reject, so the director can combine parts across sketches.` : ''}
3. Do record every vote and note with those two commands (they append to the study's feedback log; that is how the
   director reads you). Do not edit any file by hand. Reply with your votes in one line each.`;
    const file = join(dir, 'jam', `${a}-r${round}-${phase}.md`);
    writeFileSync(file, `# Art Lab design jam: ${id}, round ${round}, ${phase}

${common}
${phase === 'review' ? review : sketch ? sketchJob : build}
`);
    console.log(rel(file));
  }
}

const SIZES: Record<string, [number, number]> = { phone: [390, 844], tablet: [1180, 820], desktop: [1440, 900] };

/**
 * Headless screenshots for self-review. By default it reproduces how the reviewer looked (their usual screen size,
 * light, tone, exposure, pixel scaling and hidden layers, from the feedback log); `--fresh` ignores that.
 *   --each [--variants a,b]   one shot per variant (focus view); otherwise one --mode view (grid by default)
 *   --light a,b  --times 0,1.5,4  --size phone,tablet,WxH   every combination
 *   --sheet                   also compose everything into one labelled contact sheet (rows: variant/view; cols: the rest)
 */
async function capture(id: string) {
  const { chromium } = await import('playwright-core');
  const study = await info(id);
  const seen = flags.fresh ? null : reviewConditions(readLog(ROOT, id));
  // reuse a running dev server that serves this study (several agents capturing at once share it); else start one
  const base = str('url') || await runningServer(id);
  const vite = base ? null : await startVite({ quiet: true, port: 5390 });
  const origin = base || `http://localhost:${vite!.port}`;
  const sizes: Array<[number, number]> = str('size') ? str('size').split(',').map((s) => SIZES[s] ?? (s.split('x').map(Number) as [number, number]))
    : seen?.screen ? [seen.screen] : [SIZES.tablet];
  const lights = str('light') ? str('light').split(',') : seen?.light ? [seen.light] : [''];
  // animated studies: default to their named moments (t=0 can be an empty frame, e.g. before any vapor has risen)
  const times = str('times') ? str('times').split(',').map(Number) : study.markers?.length ? study.markers.map((m) => m.t) : [undefined];
  const defaults: Record<string, string> = {};
  if (seen) {
    if (seen.pixelated != null) defaults.px = seen.pixelated ? '1' : '0';
    if (seen.tone) defaults.tone = seen.tone;
    if (seen.exposure != null) defaults.exp = String(seen.exposure);
    if (seen.bg) defaults.bg = seen.bg;
    if (seen.layers) defaults.hide = Object.entries(seen.layers).filter(([, on]) => !on).map(([k]) => k).join(',');
    if (seen.shadows === false) defaults.shadows = '0';
    console.error(`(as reviewed: ${describeView({ ...seen, mode: 'focus' })}${seen.pixelated ? ', pixelated' : ''}; --fresh to ignore)`);
  }
  const explicit = Object.fromEntries(new URLSearchParams(str('query')));
  const stamp = `${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 23)}-${process.pid}`; // unique per concurrent run
  const out = resolve(ROOT, str('out', `.cache/art-lab/${id}/${stamp}`));
  mkdirSync(out, { recursive: true });
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const shots: Array<{ file: string; row: string; col: string }> = [], errors: string[] = [];
  const costs = new Map<string, { calls: number; tris: number }>();
  const variants = str('variants').split(',').filter(Boolean);
  try {
    for (const [w, h] of sizes) {
      const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
      for (const light of lights) for (const t of times) {
        const common: Record<string, string> = { ...defaults, ...(light ? { light } : {}), ...(t != null ? { t: String(t) } : {}), ...explicit };
        const col = [light, t != null ? `t=${t}s` : '', sizes.length > 1 ? `${w}×${h}` : ''].filter(Boolean).join(' · ') || 'view';
        const jobs: Array<{ row: string; q: Record<string, string> }> = [];
        if (flags.each) {
          for (const v of variants.length ? variants : (study.variants ?? []).filter((x) => !str('round') || String(x.round) === str('round')).map((x) => x.id)) jobs.push({ row: v, q: { mode: 'focus', a: v, round: 'all', chrome: '0', ...common } });
        } else {
          const mode = str('mode', 'grid');
          jobs.push({ row: mode, q: { mode, round: str('round', variants.length ? 'all' : 'latest'), chrome: flags.chrome ? '1' : '0', ...(variants[0] ? { a: variants[0] } : {}), ...(variants[1] ? { b: variants[1] } : {}), ...common } });
        }
        for (const job of jobs) {
          await page.goto(`${origin}/dev/art-lab.html?${new URLSearchParams({ study: id, ...job.q })}`);
          await page.waitForFunction(() => (window as any).__artLab?.ready, null, { timeout: 60_000 });
          await page.waitForTimeout(Number(str('settle', '300')));
          const file = join(out, `${[job.row, light, t != null ? `t${t}` : '', `${w}x${h}`].filter(Boolean).join('-')}.png`);
          // a blank frame (lost WebGL context while several captures share the CPU renderer) compresses to almost nothing:
          // reload and try again rather than hand an agent a black image to judge
          for (let tries = 0; ; tries++) {
            // the render loop must be alive and the WebGL context intact before the shot
            const f0 = await page.evaluate(() => (window as any).__artLab?.frames ?? 0);
            const alive = await page.waitForFunction((n) => ((window as any).__artLab?.frames ?? 0) > n + 1, f0, { timeout: 5000 }).then(() => true, () => false);
            const lost = await page.evaluate(() => [...document.querySelectorAll('canvas')].some((c) => {
              const gl = (c.getContext('webgl2') ?? c.getContext('webgl')) as WebGLRenderingContext | null; return !!gl && gl.isContextLost();
            }));
            const png = await page.screenshot({ path: file });
            if ((alive && !lost && png.length > 4 + (w * h) / 200) || tries >= 2) break;
            await page.reload(); await page.waitForFunction(() => (window as any).__artLab?.ready, null, { timeout: 60_000 });
            await page.waitForTimeout(Number(str('settle', '300')) + 500);
          }
          if (flags.each) {
            const c = await page.evaluate((v) => (window as any).__artLab?.cost?.[v], job.row) as { calls: number; tris: number } | undefined;
            const prev = costs.get(job.row);
            if (c) costs.set(job.row, { calls: Math.max(c.calls, prev?.calls ?? 0), tris: Math.max(c.tris, prev?.tris ?? 0) });
          }
          shots.push({ file, row: job.row, col });
        }
      }
      await page.close();
    }
    if (costs.size) writeFileSync(join(out, 'cost.json'), JSON.stringify(Object.fromEntries(costs), null, 1));
    // label sheet rows with the measured cost so reviewers judge real numbers, not guesses from the code
    for (const s of shots) { const c = costs.get(s.row); if (c) s.row = `${s.row}\n${fmtCost(c)}`; }
    if (flags.sheet && shots.length) shots.push({ file: await contactSheet(browser, out, id, shots), row: '', col: '' });
  } finally {
    await browser.close();
    await vite?.server.close();
  }
  console.log(shots.map((s) => s.file).join('\n'));
  if (costs.size) console.log(`\nMeasured cost (variant's own meshes, peak; ground/context excluded):\n${[...costs].map(([v, c]) => `  ${v}: ${fmtCost(c)}`).join('\n')}`);
  if (errors.length) { console.error(`\n${errors.length} page error(s):\n` + [...new Set(errors)].join('\n')); process.exitCode = 1; }
}

/** One labelled grid of every shot: rows = variant (or view), columns = light/time/size. */
async function contactSheet(browser: import('playwright-core').Browser, out: string, id: string, shots: Array<{ file: string; row: string; col: string }>): Promise<string> {
  const rows = [...new Set(shots.map((s) => s.row))], cols = [...new Set(shots.map((s) => s.col))];
  const cell = Math.min(440, Math.floor(2600 / cols.length));
  const img = (f: string) => `data:image/png;base64,${readFileSync(f).toString('base64')}`;
  const esc = (x: string) => x.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!);
  const html = `<html><body style="margin:0;background:#111317;color:#e9ecf1;font:14px system-ui">
    <div style="padding:8px 10px;font-weight:600">${esc(id)}</div>
    <table style="border-collapse:collapse"><tr><th></th>${cols.map((c) => `<th style="padding:4px;font-weight:500">${esc(c)}</th>`).join('')}</tr>
    ${rows.map((r) => `<tr><th style="padding:4px 8px;text-align:right;font-weight:600;white-space:pre;font-size:13px">${esc(r)}</th>${cols.map((c) => {
      const s = shots.find((x) => x.row === r && x.col === c);
      return `<td style="padding:2px">${s ? `<img src="${img(s.file)}" style="width:${cell}px;display:block">` : ''}</td>`;
    }).join('')}</tr>`).join('')}</table></body></html>`;
  const page = await browser.newPage({ viewport: { width: 200, height: 200 }, deviceScaleFactor: 1 });
  await page.setContent(html);
  await page.waitForFunction(() => [...document.images].every((i) => i.complete));
  const size = await page.evaluate(() => [document.body.scrollWidth, document.body.scrollHeight]);
  await page.setViewportSize({ width: size[0], height: size[1] });
  const file = join(out, 'sheet.png');
  await page.screenshot({ path: file, fullPage: true });
  await page.close();
  return file;
}

main().catch((e) => { console.error(e); process.exit(1); });
