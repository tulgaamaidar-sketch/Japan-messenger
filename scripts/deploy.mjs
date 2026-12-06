import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const manifest = require.resolve('wrangler/package.json');
const cli = join(dirname(manifest), require(manifest).bin.wrangler);
const config = JSON.parse(readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8'));
const db = config.d1_databases.find(entry => entry.binding === 'DB');

function wrangler(args, capture = false) {
  return execFileSync(process.execPath, [cli, ...args], {
    stdio: ['inherit', capture ? 'pipe' : 'inherit', 'inherit'],
    encoding: 'utf8'
  });
}

if (!db.database_id) {
  const databases = JSON.parse(wrangler(['d1', 'list', '--json'], true));
  if (!databases.some(existing => existing.name === db.database_name)) {
    wrangler(['d1', 'create', db.database_name, '--no-update-config']);
  }
}
wrangler(['d1', 'migrations', 'apply', db.binding, '--remote', '--force']);
wrangler(['deploy', '--experimental-provision']);
