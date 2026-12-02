import {
  loadManifest,
  ManifestError,
  type PackFileLoader,
  type StyleManifest,
} from '@carved/style-packs';

import type { AssetsFetcher, PackBucket } from './bindings';

export interface PackSource {
  readonly manifest: () => Promise<StyleManifest>;
  readonly loadFile: PackFileLoader;
}

/** Where a deployed pack's files live inside the Worker's static assets. */
export const ASSETS_PACK_PREFIX = '/_packs/';
/** Asset requests only need a URL with the right path; the host is ignored. */
const ASSETS_ORIGIN = 'https://assets.invalid';
const HTTP_NOT_FOUND = 404;

/** Reads one pack file, or null if it doesn't exist. */
type PackFileReader = (path: string) => Promise<Uint8Array | null>;

/** Reads a style pack from R2 under `<packId>/`. */
export function r2PackSource(bucket: PackBucket, packId: string): PackSource {
  return cachedPackSource(packId, 'R2', async (path) => {
    const object = await bucket.get(`${packId}/${path}`);
    return object ? new Uint8Array(await object.arrayBuffer()) : null;
  });
}

/** Reads a style pack shipped with the Worker as static assets under `/_packs/<packId>/`. */
export function assetsPackSource(assets: AssetsFetcher, packId: string): PackSource {
  return cachedPackSource(packId, 'the Worker assets', async (path) => {
    const response = await assets.fetch(
      new Request(`${ASSETS_ORIGIN}${ASSETS_PACK_PREFIX}${packId}/${path}`),
    );
    if (response.status === HTTP_NOT_FOUND) return null;
    if (!response.ok)
      throw new Error(`Reading ${path} from the Worker assets failed (HTTP ${response.status}).`);
    return new Uint8Array(await response.arrayBuffer());
  });
}

/**
 * Pack files are immutable per pack version, so they are kept in isolate memory
 * after the first read. Failures aren't remembered, so a fixed store recovers
 * without a redeploy.
 */
function cachedPackSource(packId: string, where: string, read: PackFileReader): PackSource {
  const files = new Map<string, Promise<Uint8Array>>();
  const loadFile: PackFileLoader = (path) => {
    let file = files.get(path);
    if (!file) {
      file = read(path).then((bytes) => {
        if (!bytes)
          throw new ManifestError(`Style pack "${packId}" is missing "${path}" in ${where}.`);
        return bytes;
      });
      files.set(path, file);
      file.catch(() => files.delete(path));
    }
    return file;
  };
  let manifest: Promise<StyleManifest> | null = null;
  return {
    manifest: () => {
      manifest ??= loadManifest(loadFile);
      manifest.catch(() => {
        manifest = null;
      });
      return manifest;
    },
    loadFile,
  };
}
