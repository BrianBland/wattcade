// Run with the same account credentials as the game deploy. Provision the lab's own resources.
import {execFileSync} from 'node:child_process';
import {readFile,writeFile,rm} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';

function required(key) {
  const value = process.env[key]?.trim();
  if (!value) throw Error('Missing ' + key);
  return value;
}
const account = required('CLOUDFLARE_ACCOUNT_ID');
const token = required('CLOUDFLARE_API_TOKEN');
const team = required('ART_LAB_ACCESS_TEAM'), aud = required('ART_LAB_ACCESS_AUD');
const publishers = required('ART_LAB_PUBLISHER_IDS'), hostname = required('ART_LAB_HOSTNAME');
if (!/^[a-z0-9-]+$/.test(team) || !/^[0-9a-f]{64}$/.test(aud)) throw Error('Invalid Access team or audience');
if (!/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(hostname) || hostname === 'wattcade.brianb.land') throw Error('Use a dedicated lab hostname');
const name = 'wattcade-art-lab';
const service = 'https://api.cloudflare.com/client/v4/accounts/' + encodeURIComponent(account);
async function api(path, method = 'GET', body) {
  const response = await fetch(service + path, {method, headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:body && JSON.stringify(body)});
  const data = await response.json();
  if (!response.ok || !data.success) throw Error(`${method} ${path}: ${JSON.stringify(data.errors)}`);
  return data.result;
}
const databases = await api('/d1/database?name=' + name);
const db = databases.find(db=>db.name === name) || await api('/d1/database','POST',{name});
const buckets = await api('/r2/buckets?name_contains=' + name);
if (!buckets.buckets.some(b=>b.name === name)) await api('/r2/buckets','POST',{name});
const config = JSON.parse(await readFile(new URL('wrangler.jsonc',import.meta.url),'utf8'));
config.d1_databases[0].database_id = db.uuid;
config.routes = [{pattern:hostname,custom_domain:true}];
config.vars = {ACCESS_TEAM:team,ACCESS_AUD:aud,PUBLISHER_IDS:publishers};
const file = fileURLToPath(new URL('wrangler.generated.json',import.meta.url));
try {
  await writeFile(file,JSON.stringify(config));
  const wrangler = args => execFileSync('node_modules/.bin/wrangler',[...args,'--config',file],{stdio:'inherit'});
  wrangler(['d1','migrations','apply','DB','--remote']);
  wrangler(['deploy']);
} finally { await rm(file,{force:true}); }
