const path = require('node:path'), {execFileSync} = require('node:child_process');
const {syncCatalog} = require('./sync-contribution-catalog.cjs');
async function deploy({root = path.resolve(__dirname, '..'), sync = syncCatalog,
  run = (file, args) => execFileSync(process.execPath, [path.join(root, file), ...args], {cwd: root, stdio: 'inherit'})} = {}) {
  // Check the actual release output before any backend write. Never bypass sync.
  run('tests/deployment.cjs', []);
  await sync({root});
  run('node_modules/wrangler/bin/wrangler.js', ['deploy']);
}
module.exports = {deploy};
if (require.main === module) deploy().catch(error => {
  // Child process errors can include arguments; use only our safe sync codes.
  console.error(/^CATALOG_|^BUILD_CATALOG_|^INVALID_SUPABASE_/.test(error.message) ? error.message : 'DEPLOYMENT_FAILED: inspect the preceding validation/deployment output');
  process.exitCode = 1;
});
