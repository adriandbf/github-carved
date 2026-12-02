/**
 * Assembles the Worker's static assets in apps/endpoint/.assets: the demo site
 * (apps/web/out) plus the deployed style pack's files under _packs/<pack id>/.
 * Pack frames come from packs/<pack> when present locally, otherwise from the
 * pack's GitHub Release, the same place the Action downloads them from.
 *
 * Usage: pnpm --filter @carved/endpoint build:assets
 */
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import {
  allFramePaths,
  MANIFEST_FILE,
  packReleaseTag,
  parseManifest,
  releaseAssetName,
} from '@carved/style-packs';

const ENDPOINT_DIR = join(import.meta.dirname, '..');
const REPO_ROOT = join(ENDPOINT_DIR, '..', '..');
const ASSETS_DIR = join(ENDPOINT_DIR, '.assets');
const SITE_DIR = join(REPO_ROOT, 'apps', 'web', 'out');
const RELEASE_REPOSITORY = 'adriandbf/github-carved';

/** The pack the Worker serves, from STYLE_PACK in wrangler.toml. */
function configuredPack(): string {
  const toml = readFileSync(join(ENDPOINT_DIR, 'wrangler.toml'), 'utf8');
  const match = /^STYLE_PACK\s*=\s*"([a-z0-9-]+)"/m.exec(toml);
  if (!match?.[1]) throw new Error('wrangler.toml has no STYLE_PACK.');
  return match[1];
}

async function packFile(packDir: string, releaseUrl: string, path: string): Promise<Uint8Array> {
  const local = join(packDir, path);
  if (existsSync(local)) return new Uint8Array(readFileSync(local));
  const response = await fetch(`${releaseUrl}/${releaseAssetName(path)}`);
  if (!response.ok)
    throw new Error(`Couldn't download ${path} from ${releaseUrl} (HTTP ${response.status}).`);
  return new Uint8Array(await response.arrayBuffer());
}

if (!existsSync(join(SITE_DIR, 'index.html'))) {
  throw new Error("The demo site isn't built. Run: pnpm --filter @carved/web build");
}
rmSync(ASSETS_DIR, { recursive: true, force: true });
cpSync(SITE_DIR, ASSETS_DIR, { recursive: true });

const pack = configuredPack();
const packDir = join(REPO_ROOT, 'packs', pack);
const manifestBytes = readFileSync(join(packDir, MANIFEST_FILE));
const manifest = parseManifest(JSON.parse(manifestBytes.toString('utf8')));
const releaseUrl = `https://github.com/${RELEASE_REPOSITORY}/releases/download/${packReleaseTag(manifest)}`;
const outDir = join(ASSETS_DIR, '_packs', pack);

let bytes = 0;
const paths = allFramePaths(manifest);
for (const path of [MANIFEST_FILE, ...paths]) {
  const target = join(outDir, path);
  mkdirSync(dirname(target), { recursive: true });
  const data =
    path === MANIFEST_FILE
      ? new Uint8Array(manifestBytes)
      : await packFile(packDir, releaseUrl, path);
  writeFileSync(target, data);
  bytes += data.length;
}
console.log(
  `Assembled ${ASSETS_DIR}: the demo site plus ${pack}@${manifest.version} ` +
    `(${paths.length} frames, ${Math.round(bytes / 1024)} KB).`,
);
