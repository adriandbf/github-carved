import { allFramePaths } from './frames';
import { MANIFEST_FILE } from './load';
import { ManifestError, type StyleManifest } from './manifest';

/**
 * Release assets are a flat list of names, so pack-relative paths are flattened by
 * joining their segments with `__`:
 *
 *   statues/laocoon-01/light/35-rough.webp → statues__laocoon-01__light__35-rough.webp
 *
 * Segments may only use the characters GitHub keeps in asset names, and may neither
 * contain `__` nor start or end with `_`, so every `__` in a name is a separator and
 * the mapping is reversible and collision-free.
 */
export const ASSET_SEPARATOR = '__';
const ASSET_SEGMENT = /^[A-Za-z0-9.-](?:[A-Za-z0-9._-]*[A-Za-z0-9.-])?$/;

/** The GitHub Release that hosts a pack version's frames, e.g. `pack-photoreal-marble-v1.0.0`. */
export function packReleaseTag(manifest: Pick<StyleManifest, 'id' | 'version'>): string {
  return `pack-${manifest.id}-v${manifest.version}`;
}

/** The release asset name for a pack-relative path. */
export function releaseAssetName(path: string): string {
  const segments = path.split('/');
  for (const segment of segments) {
    if (
      !ASSET_SEGMENT.test(segment) ||
      segment === '.' ||
      segment === '..' ||
      segment.includes(ASSET_SEPARATOR)
    ) {
      throw new ManifestError(
        `Pack file "${path}" can't be a release asset: each path segment must use only ` +
          `letters, digits, ".", "_" and "-", must not start or end with "_", and must not contain "${ASSET_SEPARATOR}".`,
      );
    }
  }
  return segments.join(ASSET_SEPARATOR);
}

export interface ReleaseAsset {
  /** Path relative to the pack root. */
  readonly path: string;
  readonly assetName: string;
}

/**
 * Maps every file of a pack to its release asset, after checking that the manifest
 * and every frame it references are present.
 */
/** GitHub's limit on assets per release. */
export const MAX_RELEASE_ASSETS = 1000;

export function planReleaseAssets(
  manifest: StyleManifest,
  files: readonly string[],
): ReleaseAsset[] {
  const present = new Set(files);
  const missing = [MANIFEST_FILE, ...allFramePaths(manifest)].filter((path) => !present.has(path));
  if (missing.length > 0) {
    throw new ManifestError(
      `Pack "${manifest.id}" is missing ${missing.length} file(s) its manifest needs, e.g. "${missing[0]}". Render the pack first.`,
    );
  }
  if (present.size > MAX_RELEASE_ASSETS) {
    throw new ManifestError(
      `Pack "${manifest.id}" has ${present.size} files, but a GitHub release holds at most ` +
        `${MAX_RELEASE_ASSETS}. Split it across releases or package frames into archives.`,
    );
  }
  return [...present].sort().map((path) => ({ path, assetName: releaseAssetName(path) }));
}
