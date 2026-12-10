import { createHash, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { gzipSync, gunzipSync } from 'node:zlib';
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { build } from 'vite';
import preact from '@preact/preset-vite';

const [command, study, argument] = process.argv.slice(2);
const root = process.cwd(), studyDir = 'dev/art-lab/studies/' + study;
const origin = new URL(process.env.ART_LAB_URL || 'https://art-lab.brianb.land');
if (origin.protocol !== 'https:' && !['localhost','127.0.0.1'].includes(origin.hostname)) throw Error('ART_LAB_URL requires HTTPS');
const headers = {};
if (process.env.CF_ACCESS_CLIENT_ID) headers['CF-Access-Client-Id'] = process.env.CF_ACCESS_CLIENT_ID;
if (process.env.CF_ACCESS_CLIENT_SECRET) headers['CF-Access-Client-Secret'] = process.env.CF_ACCESS_CLIENT_SECRET;
const parentPath = join('.cache/art-lab/cloud', study || '', 'parent');
const hash = data => createHash('sha256').update(data).digest('hex');
async function request(path, options = {}) {
  const r = await fetch(new URL('/__art-lab/' + path, origin), {...options, headers:{...headers,...options.headers},redirect:'manual'});
  if (!r.ok) throw Error(`${r.status} ${path}: ${(await r.text()).slice(0,180)}`);
  return r;
}
async function post(path, data) {
  return request(path, {method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(data)});
}
async function upload(bytes) {
  const key = hash(bytes);
  await request('blob/' + key,{method:'PUT',body:bytes});
  return key;
}
async function walk(dir) {
  const files = [];
  for (const entry of await readdir(dir,{withFileTypes:true})) {
    if (entry.name.startsWith('.') || entry.name === 'feedback.jsonl' || entry.name === 'node_modules') continue;
    const path = join(dir,entry.name);
    if (entry.isDirectory()) files.push(...await walk(path));
    if (entry.isFile()) files.push(path);
  }
  return files;
}
function validSource(path) {
  return typeof path === 'string' && /^(dev\/art-lab\/|src\/|public\/)/.test(path) && !isAbsolute(path) &&
    path.split('/').every(x => x && !x.startsWith('.') && !x.includes('\\') && !x.includes(':') && x !== 'node_modules' && x !== 'feedback.jsonl');
}
async function publish() {
  const temp = await mkdtemp(join(tmpdir(),'art-lab-build-'));
  try {
    const sources = new Set(await walk(studyDir));
    const revision = randomUUID();
    const parent = argument ?? (await readFile(parentPath,'utf8').catch(e=>{if(e.code==='ENOENT')return '';throw e})).trim();
    await build({
      configFile:false,root,publicDir:false,base:'./',define:{'import.meta.env.ART_REVISION':JSON.stringify(revision)},
      plugins:[{
        name:'publish-one-study',enforce:'pre',
        transform(code,id) {
          if (id === join(root,'dev/art-lab/client.ts')) return code.replaceAll('./studies/*/*/', './studies/' + study + '/');
        },
        generateBundle(_,bundle) {
          for (const id of this.getModuleIds()) {
            const file = relative(root,id.split('?')[0]);
            if (validSource(file)) sources.add(file);
          }
          for (const item of Object.values(bundle)) if (item.type === 'asset') {
            for (const name of item.originalFileNames || []) if (validSource(name)) sources.add(name);
          }
        },
      },preact()],
      build:{outDir:temp,assetsInlineLimit:0,target:'es2022',rollupOptions:{input:join(root,'dev/art-lab.html')}},
    });
    const source = {};
    for (const name of [...sources].sort()) {
      if (!validSource(name) || !validSource(relative(root, await realpath(name)))) throw Error('Invalid source path ' + name);
      source[name] = (await readFile(name)).toString('base64');
    }
    const base = execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
    const sourceKey = await upload(gzipSync(JSON.stringify({base,source})));
    const files = {};
    for (const name of await walk(temp)) files[relative(temp,name)] = await upload(await readFile(name));
    await post('publish',{study,revision,parent,source:sourceKey,files});
    await mkdir(dirname(parentPath),{recursive:true});
    await writeFile(parentPath,revision);
    console.log(new URL('/review/' + study + '/' + revision + '/dev/art-lab.html?study=' + encodeURIComponent(study),origin).href);
  } finally {await rm(temp,{recursive:true,force:true});}
}
async function pull() {
  if (!argument) throw Error('pull requires a new destination directory');
  const response = await request('source?study=' + encodeURIComponent(study));
  const revision = response.headers.get('x-art-revision');
  const {base,source} = JSON.parse(gunzipSync(Buffer.from(await response.arrayBuffer()),{maxOutputLength:256*1024*1024}).toString());
  const log = await (await request('feedback?study=' + encodeURIComponent(study))).json();
  if (!revision || !/^[a-f0-9-]{36}$/.test(revision) || !/^[a-f0-9]{40}$/.test(base) || !Object.keys(source).every(validSource)) throw Error('Invalid source bundle');
  // A new directory avoids overwriting local edits, including when two agents pull the same revision.
  await mkdir(argument);
  for (const [path, encoded] of Object.entries(source)) {
    const dest = join(argument,path);
    await mkdir(dirname(dest),{recursive:true});
    await writeFile(dest,Buffer.from(encoded,'base64'),{flag:'wx'});
  }
  const feedback = join(argument,studyDir,'feedback.jsonl');
  await mkdir(dirname(feedback),{recursive:true});
  await writeFile(feedback,log.map(e=>JSON.stringify(e)+'\n').join(''));
  await mkdir(dirname(join(argument,parentPath)),{recursive:true});
  await writeFile(join(argument,parentPath),revision);
  console.log(`Editable overlay: ${resolve(argument)}\nGit base: ${base}\nParent revision: ${revision}`);
}

try {
  if (command === 'list') console.log(await (await request('catalog')).json());
  else {
    if (!/^[a-z0-9_][a-z0-9_-]*\/[a-z0-9][a-z0-9_-]*$/.test(study || '')) throw Error('Expected <scope>/<study>');
    if (command === 'publish') await publish();
    else if (command === 'pull') await pull();
    else if (command === 'feedback') console.log(JSON.stringify(await (await request('feedback?study=' + encodeURIComponent(study))).json(),null,2));
    else if (command === 'import-feedback') {
      const revision = (await readFile(parentPath,'utf8')).trim();
      const entries = (await readFile(join(studyDir,'feedback.jsonl'),'utf8')).trim().split('\n').filter(Boolean).map(line=>JSON.parse(line));
      for (const entry of entries) await post('import',{study,revision,entry});
      console.log(`Imported ${entries.length} entries. Existing IDs are preserved.`);
    } else if (command === 'post') {
      const revision = (await readFile(parentPath,'utf8')).trim();
      const entry = JSON.parse(await readFile(argument,'utf8'));
      await post('feedback',{study,revision,entry});
    } else throw Error('Commands: list, publish <study> [parent], pull <study> <new-dir>, feedback <study>, post <study> <entry.json>');
  }
} catch(e) { console.error(e.message); process.exitCode = 1; }
