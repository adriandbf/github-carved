/**
 * Uploads a style pack's files from packs/<pack> as assets of the GitHub Release
 * `pack-<id>-v<version>` (and, for per-statue packs, one release per statue), which the
 * Action downloads frames from. Paths are flattened into asset names by
 * `releaseAssetName` and assigned to releases by `releaseTagForPath` (see src/release.ts).
 *
 * Usage: pnpm release-pack <pack> [--repo owner/name] [--dry-run] [--clobber]
 * Requires the GitHub CLI (`gh auth login`) with write access to the repository.
 * Pack versions are immutable: re-uploading an existing asset needs --clobber.
 */
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, sep } from 'node:path';

import {
  MANIFEST_FILE,
  packReleaseTag,
  parseManifest,
  planReleaseAssets,
  type ReleaseAsset,
} from '../src';

const DEFAULT_REPOSITORY = 'adriandbf/github-carved';
/** Keeps each `gh release upload` command line well under OS argument limits. */
const UPLOAD_BATCH_SIZE = 50;
const PACKS_DIR = join(import.meta.dirname, '..', '..', '..', 'packs');

const args = process.argv.slice(2);
const flagValue = (name: string) => {
  const index = args.indexOf(name);
  return index === -1 ? undefined : args[index + 1];
};
const repository = flagValue('--repo') ?? DEFAULT_REPOSITORY;
const pack = args.find((arg, index) => !arg.startsWith('--') && args[index - 1] !== '--repo');
const dryRun = args.includes('--dry-run');
const clobber = args.includes('--clobber');

if (!pack) {
  console.error('Usage: pnpm release-pack <pack> [--repo owner/name] [--dry-run] [--clobber]');
  process.exit(1);
}

const packDir = join(PACKS_DIR, pack);
const manifest = parseManifest(JSON.parse(readFileSync(join(packDir, MANIFEST_FILE), 'utf8')));
if (manifest.id !== pack) {
  console.error(`packs/${pack}/${MANIFEST_FILE} has id "${manifest.id}"; expected "${pack}".`);
  process.exit(1);
}

const files = readdirSync(packDir, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile() && entry.name !== '.DS_Store')
  .map((entry) => relative(packDir, join(entry.parentPath, entry.name)).split(sep).join('/'));
const assets = planReleaseAssets(manifest, files);
const releases = new Map<string, ReleaseAsset[]>();
for (const asset of assets) releases.set(asset.tag, [...(releases.get(asset.tag) ?? []), asset]);

for (const [tag, tagAssets] of releases) {
  console.log(`${tagAssets.length} asset(s) for release ${tag} on ${repository}:`);
  for (const { path, assetName } of tagAssets) console.log(`  ${path} → ${assetName}`);
}
if (dryRun) process.exit(0);

const gh = (ghArgs: string[]) =>
  execFileSync('gh', ghArgs, { stdio: ['ignore', 'pipe', 'inherit'], encoding: 'utf8' });

const releaseExists = (tag: string) => {
  try {
    gh(['release', 'view', tag, '--repo', repository, '--json', 'tagName']);
    return true;
  } catch {
    // `gh release view` exits non-zero when the release doesn't exist.
    return false;
  }
};

const mainTag = packReleaseTag(manifest);
const releaseTitle = (tag: string) =>
  tag === mainTag
    ? `Style pack ${manifest.id} ${manifest.version}`
    : `Style pack ${manifest.id} ${manifest.version}, statue ${tag.slice(mainTag.length + 1)}`;

function upload(tag: string, tagAssets: readonly ReleaseAsset[]): void {
  if (!releaseExists(tag)) {
    gh([
      'release',
      'create',
      tag,
      '--repo',
      repository,
      '--title',
      releaseTitle(tag),
      '--notes',
      `Frames for the ${manifest.id} style pack, version ${manifest.version}. The GitHub Action downloads the frames it needs from here.`,
      '--latest=false',
    ]);
    console.log(`Created release ${tag}.`);
  }
  // gh names each asset after its file, so stage copies under their flattened names.
  const staging = mkdtempSync(join(tmpdir(), `carved-release-${pack}-`));
  try {
    for (const { path, assetName } of tagAssets)
      copyFileSync(join(packDir, path), join(staging, assetName));
    for (let start = 0; start < tagAssets.length; start += UPLOAD_BATCH_SIZE) {
      const batch = tagAssets.slice(start, start + UPLOAD_BATCH_SIZE);
      gh([
        'release',
        'upload',
        tag,
        '--repo',
        repository,
        ...(clobber ? ['--clobber'] : []),
        ...batch.map(({ assetName }) => join(staging, assetName)),
      ]);
      console.log(
        `${tag}: uploaded ${Math.min(start + UPLOAD_BATCH_SIZE, tagAssets.length)}/${tagAssets.length}.`,
      );
    }
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
  console.log(`Done: https://github.com/${repository}/releases/tag/${tag}`);
}

for (const [tag, tagAssets] of releases) upload(tag, tagAssets);
