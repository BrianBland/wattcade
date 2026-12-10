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
let team = process.env.ART_LAB_ACCESS_TEAM, aud = process.env.ART_LAB_ACCESS_AUD;
const publishers = process.env.ART_LAB_PUBLISHER_IDS || '';
const hostname = required('ART_LAB_HOSTNAME');
if (!/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(hostname) || hostname === 'wattcade.brianb.land') throw Error('Use a dedicated lab hostname');
const name = 'wattcade-art-lab';
const service = 'https://api.cloudflare.com/client/v4/accounts/' + encodeURIComponent(account);
async function api(path, method = 'GET', body) {
  const response = await fetch(service + path, {method, headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:body && JSON.stringify(body)});
  const data = await response.json();
  if (!response.ok || !data.success) throw Error(`${method} ${path}: ${JSON.stringify(data.errors)}`);
  return data.result;
}
// An explicitly configured audience supports accounts that manage Access separately.
if (!team || !aud) {
  const email = required('ART_LAB_REVIEWER_EMAIL').toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw Error('Invalid reviewer email');
  const org = await api('/access/organizations');
  team = org.auth_domain?.match(/^([a-z0-9-]+)\.cloudflareaccess\.com$/)?.[1];
  if (!team) throw Error('Configure a Cloudflare Zero Trust team domain first');
  const apps = await api('/access/apps?domain=' + encodeURIComponent(hostname));
  let app = apps.find(item => item.domain === hostname);
  if (!app) {
    app = await api('/access/apps', 'POST', {
      name: 'Wattcade Art Lab', type: 'self_hosted', domain: hostname, session_duration: '24h',
      policies: [{name:'Art Lab reviewers', decision:'allow', include:[{email:{email}}]}],
    });
  } else {
    if (app.type !== 'self_hosted' || app.name !== 'Wattcade Art Lab') throw Error('Existing hostname has a separately managed Access app; configure its team and AUD');
    const policies = await api('/access/apps/' + app.id + '/policies');
    if (!policies.some(policy => policy.decision === 'allow' && policy.include?.some(rule => rule.email?.email === email))) {
      throw Error('Add the configured reviewer to the existing Access policy');
    }
  }
  aud = app.aud;
}
if (!/^[a-z0-9-]+$/.test(team) || !/^[0-9a-f]{64}$/.test(aud)) throw Error('Invalid Access team or audience');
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
