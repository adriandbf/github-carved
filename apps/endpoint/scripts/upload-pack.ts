/**
 * Uploads a style pack from packs/<pack> to R2 under <pack>/<path>.
 *
 * Usage: pnpm --filter @carved/endpoint upload-pack [pack] [--local]
 * Requires `wrangler login` (or CLOUDFLARE_API_TOKEN) for remote uploads.
 */
import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { join, relative } from 'node:path';

const BUCKET = 'github-carved-packs';
const args = process.argv.slice(2);
const pack = args.find((arg) => !arg.startsWith('--')) ?? 'geo-placeholder';
const target = args.includes('--local') ? '--local' : '--remote';
const packDir = join(import.meta.dirname, '..', '..', '..', 'packs', pack);

const files = readdirSync(packDir, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => relative(packDir, join(entry.parentPath, entry.name)))
  .sort();

for (const [index, file] of files.entries()) {
  const key = `${BUCKET}/${pack}/${file.split('\\').join('/')}`;
  execFileSync('wrangler', ['r2', 'object', 'put', key, '--file', join(packDir, file), target], {
    stdio: 'ignore',
  });
  console.log(`[${index + 1}/${files.length}] ${key}`);
}
