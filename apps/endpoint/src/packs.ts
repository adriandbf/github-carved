import {
  loadManifest,
  ManifestError,
  type PackFileLoader,
  type StyleManifest,
} from '@carved/style-packs';

import type { PackBucket } from './bindings';

export interface PackSource {
  readonly manifest: () => Promise<StyleManifest>;
  readonly loadFile: PackFileLoader;
}

/**
 * Reads a style pack from R2 under `<packId>/`. Files are immutable per pack
 * version, so they are kept in isolate memory after the first read.
 */
export function r2PackSource(bucket: PackBucket, packId: string): PackSource {
  const files = new Map<string, Promise<Uint8Array>>();
  const loadFile: PackFileLoader = (path) => {
    let file = files.get(path);
    if (!file) {
      file = readObject(bucket, packId, path);
      files.set(path, file);
      // Don't remember failures, so a fixed bucket recovers without a redeploy.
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

async function readObject(bucket: PackBucket, packId: string, path: string): Promise<Uint8Array> {
  const object = await bucket.get(`${packId}/${path}`);
  if (!object) throw new ManifestError(`Style pack "${packId}" is missing "${path}" in R2.`);
  return new Uint8Array(await object.arrayBuffer());
}
