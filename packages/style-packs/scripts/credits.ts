/**
 * Regenerates CREDITS.md from packs/<pack>/manifest.json.
 *
 * Usage: pnpm credits          (write)
 *        pnpm credits --check  (fail if CREDITS.md is out of date)
 */
import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

import { parseManifest, renderCredits } from '../src';

const REPO_ROOT = join(import.meta.dirname, '..', '..', '..');
const PACKS_DIR = join(REPO_ROOT, 'packs');
const CREDITS_FILE = join(REPO_ROOT, 'CREDITS.md');

const manifests = readdirSync(PACKS_DIR, { withFileTypes: true })
  .filter(
    (entry) => entry.isDirectory() && existsSync(join(PACKS_DIR, entry.name, 'manifest.json')),
  )
  .map((entry) =>
    parseManifest(JSON.parse(readFileSync(join(PACKS_DIR, entry.name, 'manifest.json'), 'utf8'))),
  );
const credits = renderCredits(manifests);

if (process.argv.includes('--check')) {
  const current = existsSync(CREDITS_FILE) ? readFileSync(CREDITS_FILE, 'utf8') : '';
  if (current !== credits) {
    console.error("CREDITS.md is out of date. Run 'pnpm credits' and commit the result.");
    process.exit(1);
  }
  console.log('CREDITS.md is up to date.');
} else {
  writeFileSync(CREDITS_FILE, credits);
  console.log(`Wrote CREDITS.md for ${manifests.length} pack(s).`);
}
