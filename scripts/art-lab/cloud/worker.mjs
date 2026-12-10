import { createRemoteJWKSet, jwtVerify } from 'jose';

const keys = new Map();
const studyPattern = /^[a-z0-9_][a-z0-9_-]*\/[a-z0-9][a-z0-9_-]*$/;
const hashPattern = /^[a-f0-9]{64}$/;
const revisionPattern = /^[a-f0-9-]{36}$/;
const pathPattern = /^(?:[\w-][\w.-]*\/)*[\w-][\w.-]*$/;
const kinds = ['comment', 'verdict', 'attr', 'reply', 'resolve'];
const noStore = { 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' };
const json = (data, status = 200) => Response.json(data, { status, headers: noStore });
const error = (text, status) => json({ error: text }, status);

async function identify(req, env) {
  const token = req.headers.get('Cf-Access-Jwt-Assertion');
  if (!token || !env.ACCESS_TEAM || !env.ACCESS_AUD || !/^[a-z0-9-]+$/.test(env.ACCESS_TEAM)) return null;
  const issuer = 'https://' + env.ACCESS_TEAM + '.cloudflareaccess.com';
  if (!keys.has(issuer)) keys.set(issuer, createRemoteJWKSet(new URL(issuer + '/cdn-cgi/access/certs')));
  const { payload } = await jwtVerify(token, keys.get(issuer), { issuer, audience: env.ACCESS_AUD, algorithms: ['RS256'], requiredClaims: ['exp'] });
  const service = typeof payload.common_name === 'string' && payload.common_name;
  const id = service || payload.email;
  if (typeof id !== 'string' || !id) return null;
  return { id, service: !!service, publish: !!service && (env.PUBLISHER_IDS || '').split(',').map(x => x.trim()).includes(id) };
}

async function current(db, study, revision) {
  const q = revision ? db.prepare('SELECT * FROM revisions WHERE study=? AND revision=?').bind(study, revision)
    : db.prepare('SELECT * FROM revisions WHERE study=? ORDER BY seq DESC LIMIT 1').bind(study);
  return q.first();
}

const maxBlob = 64 * 1024 * 1024;
async function readLimited(req, limit) {
  if (Number(req.headers.get('content-length')) > limit) throw new RangeError();
  const reader = req.body?.getReader();
  if (!reader) return new Uint8Array();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) { await reader.cancel(); throw new RangeError(); }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let i = 0;
  for (const chunk of chunks) { bytes.set(chunk, i); i += chunk.length; }
  return bytes;
}
const readJson = async (req, limit) => JSON.parse(new TextDecoder().decode(await readLimited(req, limit)));
const urlFor = (s, r) => '/review/' + s + '/' + r + '/dev/art-lab.html?study=' + encodeURIComponent(s);
const mime = { html: 'text/html; charset=utf-8', css: 'text/css', js: 'text/javascript', json: 'application/json', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', svg: 'image/svg+xml', glb: 'model/gltf-binary', gltf: 'model/gltf+json', wasm: 'application/wasm', woff2: 'font/woff2', mp4: 'video/mp4' };

export async function route(req, env, user) {
  const url = new URL(req.url), path = url.pathname, db = env.DB;
  const post = req.method === 'POST';
  if (!['GET','HEAD','PUT','POST'].includes(req.method)) return error('method', 405);
  if ((post || req.method === 'PUT') && req.headers.has('Origin') && req.headers.get('Origin') !== url.origin) return error('cross-origin write', 403);
  const study = url.searchParams.get('study') || '';
  const revision = url.searchParams.get('revision') || '';
  if (path === '/' || path === '/__art-lab/catalog') {
    if (req.method !== 'GET') return error('method', 405);
    const { results } = await db.prepare('SELECT study, revision FROM revisions WHERE seq IN (SELECT MAX(seq) FROM revisions GROUP BY study) ORDER BY study').all();
    if (path !== '/') return json(results);
    const links = results.map(r => '<li><a href="' + urlFor(r.study, r.revision) + '">' + r.study + '</a></li>').join('');
    return new Response('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>Art Lab</title><main><h1>Art Lab</h1>' + (links ? '<ul>' + links + '</ul>' : '<p>No studies published yet.</p>') + '</main>', {headers:{...noStore, 'content-type':'text/html; charset=utf-8'}});
  }
  if (path.startsWith('/__art-lab/blob/') && req.method === 'PUT') {
    if (!user.publish) return error('publisher required', 403);
    const hash = path.split('/').pop();
    if (!hashPattern.test(hash)) return error('bad hash', 400);
    if (await env.ART.head(hash)) return json({hash});
    const length = req.headers.get('content-length');
    if (!length || !/^\d+$/.test(length)) return error('content length required', 411);
    if (Number(length) > maxBlob) return error('upload too large', 413);
    // R2 verifies the checksum before committing the streamed object.
    await env.ART.put(hash, req.body, {sha256:hash});
    return json({hash}, 201);
  }
  if (path === '/__art-lab/publish' && post) {
    if (!user.publish) return error('publisher required', 403);
    const m = await readJson(req, 160000);
    if (!studyPattern.test(m.study) || !revisionPattern.test(m.revision) || !(m.parent === '' || revisionPattern.test(m.parent)) ||
        !hashPattern.test(m.source) || !m.files || typeof m.files !== 'object' || !Object.hasOwn(m.files, 'dev/art-lab.html')) return error('invalid manifest', 400);
    const files = Object.entries(m.files);
    if (files.length > 400 || !files.every(([p,h]) => pathPattern.test(p) && hashPattern.test(h))) return error('invalid files', 400);
    const stored = await current(db, m.study, m.revision);
    if (stored) return stored.manifest === JSON.stringify(m) ? json({url:urlFor(m.study,m.revision)}) : error('revision already exists', 409);
    for (const hash of new Set([m.source, ...Object.values(m.files)])) if (!await env.ART.head(hash)) return error('missing upload', 400);
    const result = await db.prepare('INSERT OR IGNORE INTO revisions(study,revision,parent,manifest,actor) SELECT ?,?,?,?,? WHERE COALESCE((SELECT revision FROM revisions WHERE study=? ORDER BY seq DESC LIMIT 1),\'\')=?')
      .bind(m.study,m.revision,m.parent,JSON.stringify(m),user.id,m.study,m.parent).run();
    return result.meta.changes ? json({ url: urlFor(m.study, m.revision) }, 201) : error('study advanced; pull latest before publishing', 409);
  }
  if (path.startsWith('/review/') && req.method === 'GET') {
    const [, , scope, name, rev, ...parts] = path.split('/');
    const id = scope + '/' + name;
    if (!studyPattern.test(id) || !revisionPattern.test(rev)) return error('invalid review', 404);
    const row = await current(db, id, rev);
    const file = parts.join('/');
    const files = row && JSON.parse(row.manifest).files;
    if (!files || !Object.hasOwn(files, file)) return error('unknown file', 404);
    const blob = await env.ART.get(files[file]);
    if (!blob) return error('missing file', 404);
    return new Response(blob.body, {headers:{...noStore, 'content-type': mime[file.split('.').pop()] || 'application/octet-stream'}});
  }
  const importing = path === '/__art-lab/import';
  if ((path === '/__art-lab/feedback' || importing) && post) {
    if (importing && !user.publish) return error('publisher required', 403);
    const body = await readJson(req, 32000), e = body.entry;
    if (!studyPattern.test(body.study) || !e || !kinds.includes(e.kind) || typeof e.id !== 'string' || !/^[\w-]{1,80}$/.test(e.id) ||
        typeof body.revision !== 'string' || !revisionPattern.test(body.revision)) return error('invalid feedback', 400);
    if (!await current(db, body.study, body.revision)) return error('unknown revision', 404);
    const entry = {...e, author:importing ? (e.author === 'agent' ? 'agent' : 'human') : (user.service ? 'agent' : 'human'), by:importing ? e.by : user.id, revision:body.revision};
    await db.prepare('INSERT OR IGNORE INTO feedback(study,entry_id,entry,revision,actor) VALUES(?,?,?,?,?)')
      .bind(body.study,e.id,JSON.stringify(entry),body.revision,user.id).run();
    return json({id:e.id});
  }
  if (!studyPattern.test(study) || req.method !== 'GET') return error('not found', 404);
  const row = await current(db, study, revision);
  if (!row) return error('unknown study or revision', 404);
  if (path === '/__art-lab/source') {
    const blob = await env.ART.get(JSON.parse(row.manifest).source);
    return new Response(blob.body, {headers:{...noStore, 'content-type':'application/gzip','x-art-revision':row.revision}});
  }
  if (path === '/__art-lab/feedback') {
    const { results } = await db.prepare('SELECT entry FROM feedback WHERE study=? ORDER BY seq').bind(study).all();
    return json(results.map(x=>JSON.parse(x.entry)));
  }
  return error('not found', 404);
}

export default { async fetch(req, env) {
  const user = await identify(req,env).catch(() => null);
  if (!user) return error('Cloudflare Access authentication required', 403);
  try { return await route(req,env,user); }
  catch(e) {
    if (e instanceof RangeError) return error('upload too large',413);
    if (e instanceof SyntaxError) return error('invalid JSON',400);
    console.error('Art Lab request failed',e.name);
    return error('request failed',500);
  }
}};
