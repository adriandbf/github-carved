import {
  allFramePaths,
  releaseAssetName,
  releaseTagForPath,
  type StyleManifest,
} from '@carved/style-packs';

import type { DownloadFetch } from '../src/release-frames';

export const RELEASE_REPOSITORY = 'adriandbf/github-carved';

/** Stand-in frame bytes: the path itself, so tests can tell which frame was embedded. */
export const fakeFrame = (path: string) => new TextEncoder().encode(`frame:${path}`);

export interface FakeRelease {
  readonly fetch: DownloadFetch;
  /** Every URL requested, in order. */
  readonly requests: string[];
}

/**
 * Serves a pack's release like github.com would: every frame of `manifest` unless
 * `published` is false (no release) or the asset is listed in `withoutAssets`.
 */
export function fakeRelease(
  manifest: StyleManifest,
  options: { published?: boolean; withoutAssets?: readonly string[] } = {},
): FakeRelease {
  const published = options.published ?? true;
  const paths = allFramePaths(manifest);
  const tags = new Set(paths.map((path) => releaseTagForPath(manifest, path)));
  const assets = new Map(
    paths
      .filter((path) => !(options.withoutAssets ?? []).includes(path))
      .map((path) => [
        `https://github.com/${RELEASE_REPOSITORY}/releases/download/${releaseTagForPath(manifest, path)}/${releaseAssetName(path)}`,
        fakeFrame(path),
      ]),
  );
  const tagApiPrefix = `https://api.github.com/repos/${RELEASE_REPOSITORY}/releases/tags/`;
  const requests: string[] = [];
  const fetch: DownloadFetch = (url) => {
    requests.push(url);
    if (url.startsWith(tagApiPrefix)) {
      const tag = url.slice(tagApiPrefix.length);
      return Promise.resolve(
        published && tags.has(tag)
          ? Response.json({ tag_name: tag })
          : new Response(null, { status: 404 }),
      );
    }
    const asset = assets.get(url);
    return Promise.resolve(
      published && asset ? new Response(asset) : new Response('Not Found', { status: 404 }),
    );
  };
  return { fetch, requests };
}

/** Fails the test if anything tries to download. */
export const noNetwork: DownloadFetch = (url) =>
  Promise.reject(new Error(`Unexpected download of ${url}`));
