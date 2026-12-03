import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import {
  ManifestError,
  releaseAssetName,
  releaseTagForPath,
  type PackFileLoader,
  type StyleManifest,
} from '@carved/style-packs';

/** A download failed; the message says what went wrong and what to do about it. */
export class PackDownloadError extends Error {
  override readonly name = 'PackDownloadError';
}

export type DownloadFetch = (
  url: string,
  init: { headers: Record<string, string>; signal: AbortSignal },
) => Promise<Response>;

export interface ReleaseFrameSource {
  /** `owner/name` of the repository whose releases host the packs. */
  readonly repository: string;
  /**
   * Holds `<pack>@<version>/<path>` for every frame downloaded so far. Workflows can
   * persist it between runs with actions/cache.
   */
  readonly cacheDir: string;
  readonly fetch: DownloadFetch;
  readonly timeoutMs: number;
  /** Only used to tell a missing release from a missing asset. */
  readonly token: string;
}

const RELEASE_HINT =
  'Re-run the job, or use style_pack: geo-placeholder until this is fixed. If it keeps failing, please report it.';

/** Where a pack version's downloaded frames are cached. */
export function packCacheRoot(cacheDir: string, manifest: StyleManifest): string {
  return join(cacheDir, `${manifest.id}@${manifest.version}`);
}

/**
 * Makes sure each frame in `paths` is in the cache, downloading only the missing ones
 * from the pack's release, and returns a loader that reads from the cache.
 */
export async function loadReleaseFrames(
  manifest: StyleManifest,
  paths: readonly string[],
  source: ReleaseFrameSource,
  log: (message: string) => void,
): Promise<PackFileLoader> {
  const root = packCacheRoot(source.cacheDir, manifest);
  const unique = [...new Set(paths)].sort();
  const missing: string[] = [];
  for (const path of unique) {
    if (!(await isCached(join(root, path)))) missing.push(path);
  }
  const tags = [...new Set(missing.map((path) => releaseTagForPath(manifest, path)))];
  log(
    `Style pack ${manifest.id}@${manifest.version}: ${unique.length - missing.length} of ${unique.length} frame(s) cached` +
      (missing.length > 0 ? `, downloading ${missing.length} from ${tags.join(', ')}.` : '.'),
  );
  // Settle every download before reporting, so none is still writing when the run fails.
  const results = await Promise.allSettled(
    missing.map((path) => download(manifest, path, root, source)),
  );
  const failure = results.find((result) => result.status === 'rejected');
  if (failure) throw failure.reason;

  const available = new Set(unique);
  return async (path) => {
    if (!available.has(path)) {
      throw new ManifestError(
        `Style pack "${manifest.id}" frame "${path}" wasn't downloaded. Please report this.`,
      );
    }
    return new Uint8Array(await readFile(join(root, path)));
  };
}

async function isCached(file: string): Promise<boolean> {
  try {
    return (await readFile(file)).length > 0;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
    throw error;
  }
}

export function releaseAssetUrl(repository: string, manifest: StyleManifest, path: string): string {
  return `https://github.com/${repository}/releases/download/${releaseTagForPath(manifest, path)}/${releaseAssetName(path)}`;
}

async function download(
  manifest: StyleManifest,
  path: string,
  root: string,
  source: ReleaseFrameSource,
): Promise<void> {
  const url = releaseAssetUrl(source.repository, manifest, path);
  const bytes = await fetchBytes(url, source, async (status) => {
    if (status !== 404) return `GitHub answered ${status} for ${url}.`;
    return missingAssetMessage(manifest, path, source);
  });
  const target = join(root, path);
  await mkdir(dirname(target), { recursive: true });
  // Write then rename, so an interrupted run never leaves a truncated frame in the cache.
  const partial = `${target}.partial`;
  try {
    await writeFile(partial, bytes);
    await rename(partial, target);
  } catch (error) {
    await rm(partial, { force: true });
    throw error;
  }
}

async function fetchBytes(
  url: string,
  source: ReleaseFrameSource,
  describeStatus: (status: number) => Promise<string>,
): Promise<Uint8Array> {
  const seconds = source.timeoutMs / 1000;
  try {
    const response = await source.fetch(url, {
      headers: { Accept: 'application/octet-stream' },
      signal: AbortSignal.timeout(source.timeoutMs),
    });
    if (!response.ok) {
      throw new PackDownloadError(
        `Couldn't download a style pack frame. ${await describeStatus(response.status)}`,
      );
    }
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.length === 0) {
      throw new PackDownloadError(`Downloaded an empty file from ${url}. ${RELEASE_HINT}`);
    }
    return bytes;
  } catch (error) {
    if (error instanceof PackDownloadError) throw error;
    if (error instanceof DOMException && error.name === 'TimeoutError') {
      throw new PackDownloadError(
        `Timed out after ${seconds}s downloading ${url}. ${RELEASE_HINT}`,
        { cause: error },
      );
    }
    if (error instanceof TypeError) {
      throw new PackDownloadError(`Couldn't download ${url}: ${error.message}. ${RELEASE_HINT}`, {
        cause: error,
      });
    }
    throw error;
  }
}

/** A 404 looks the same for a missing release and a missing asset; ask the API which. */
async function missingAssetMessage(
  manifest: StyleManifest,
  path: string,
  source: ReleaseFrameSource,
): Promise<string> {
  const tag = releaseTagForPath(manifest, path);
  const pack = `${manifest.id}@${manifest.version}`;
  let status: number | null = null;
  try {
    const response = await source.fetch(
      `https://api.github.com/repos/${source.repository}/releases/tags/${tag}`,
      {
        headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${source.token}` },
        signal: AbortSignal.timeout(source.timeoutMs),
      },
    );
    status = response.status;
  } catch {
    // The download already failed; an unreachable API only makes the message less specific.
  }
  if (status === 404) {
    return `The release ${tag} that hosts style pack ${pack} doesn't exist on ${source.repository}. Use style_pack: geo-placeholder, or a version of the Action whose pack has been released.`;
  }
  if (status !== null && status >= 200 && status < 300) {
    return `The release ${tag} has no asset ${releaseAssetName(path)} (frame "${path}" of ${pack}). ${RELEASE_HINT}`;
  }
  return `The release ${tag} or its asset ${releaseAssetName(path)} (frame "${path}" of ${pack}) wasn't found on ${source.repository}. ${RELEASE_HINT}`;
}
