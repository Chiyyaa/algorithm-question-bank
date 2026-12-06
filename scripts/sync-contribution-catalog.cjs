const fs = require('node:fs'), path = require('node:path');
const {readCatalog, makeParts, hash} = require('./contribution-catalog.cjs');
async function syncCatalog({root = path.resolve(__dirname, '..'), env = process.env,
  fetcher = fetch, sleep = ms => new Promise(resolve => setTimeout(resolve, ms)), log = console.log} = {}) {
  const {revision, rows} = await readCatalog(root);
  const metadata = JSON.parse(fs.readFileSync(path.join(root, 'dist/deployment.json'), 'utf8'));
  if (metadata.contributionCatalogRevision !== revision) throw Error('BUILD_CATALOG_MISMATCH: rebuild before deployment');
  const config = JSON.parse(fs.readFileSync(path.join(root, 'wrangler.jsonc'), 'utf8'));
  const url = config.vars.SUPABASE_URL;
  if (!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url)) throw Error('INVALID_SUPABASE_URL');
  const key = env.CATALOG_SYNC_SECRET;
  if (!key || !(key.startsWith('sb_secret_') || key.startsWith('eyJ'))) throw Error('CATALOG_SYNC_SECRET_MISSING: configure an encrypted build secret');
  const headers = {'Content-Type': 'application/json', apikey: key};
  if (key.startsWith('eyJ')) headers.Authorization = 'Bearer ' + key;
  async function rpc(name, args) {
    for (let attempt = 0; attempt < 3; attempt++) {
      let response;
      try { response = await fetcher(url + '/rest/v1/rpc/' + name, {
        method: 'POST', headers, body: JSON.stringify(args), signal: AbortSignal.timeout(30000)
      }); } catch {
        if (attempt < 2) { await sleep(1000 * (attempt + 1)); continue; }
        throw Error('CATALOG_NETWORK_ERROR: ' + name);
      }
      if (!response.ok) {
        if ((response.status === 429 || response.status >= 500) && attempt < 2) { await sleep(1000 * (attempt + 1)); continue; }
        // Do not print response bodies, credentials, payloads or raw network errors.
        throw Error('CATALOG_RPC_FAILED: ' + name + ' HTTP ' + response.status);
      }
      try { return await response.json(); } catch { throw Error('CATALOG_INVALID_RESPONSE: ' + name); }
    }
  }
  const status = await rpc('public_catalog_status', {p_revision: revision});
  if (status?.ready === true) {
    log(JSON.stringify({event: 'catalog_ready', revision, records: status.records, reused: true}));
    return {revision, records: status.records, reused: true};
  }
  const parts = makeParts(rows), hashes = parts.map(hash);
  await rpc('begin_public_catalog', {p_revision: revision, p_hashes: hashes, p_input_count: rows.length});
  for (let i = 0; i < parts.length; i++) {
    await rpc('stage_public_catalog_part', {p_revision: revision, p_part: i, p_payload: parts[i]});
    log(JSON.stringify({event: 'catalog_part_ready', part: i + 1, parts: parts.length}));
  }
  const result = await rpc('finish_public_catalog', {p_revision: revision});
  if (result?.ready !== true || result.revision !== revision || result.input_count !== rows.length || !(result.records > 0)) throw Error('CATALOG_VERIFICATION_FAILED');
  const verified = await rpc('public_catalog_status', {p_revision: revision});
  if (verified?.ready !== true || verified.records !== result.records) throw Error('CATALOG_VERIFICATION_FAILED');
  log(JSON.stringify({event: 'catalog_ready', revision, records: result.records, reused: false}));
  return result;
}
module.exports = {syncCatalog};
if (require.main === module) syncCatalog().catch(error => { console.error(error.message); process.exitCode = 1; });
