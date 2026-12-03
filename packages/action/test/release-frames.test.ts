import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { parseManifest } from '@carved/style-packs';

import {
  loadReleaseFrames,
  packCacheRoot,
  PackDownloadError,
  releaseAssetUrl,
  type DownloadFetch,
  type ReleaseFrameSource,
} from '../src/release-frames';
import { fakeFrame, fakeRelease, noNetwork, RELEASE_REPOSITORY } from './fake-release';

const manifest = parseManifest({
  id: 'test-pack',
  version: '2.1.0',
  stages: 10,
  frameSize: [100, 100],
  themes: ['light', 'dark'],
  families: [
    {
      id: 'busts',
      sharedFrames: 'shared/{theme}/{stage}.webp',
      statues: [
        {
          id: 'stoic-01',
          name: 'The Stoic',
          frames: 'statues/stoic-01/{theme}/{stage}.webp',
          finishes: ['rough', 'polished'],
          credit: { source: 'Test', license: 'CC0-1.0', url: 'https://example.com' },
        },
      ],
    },
  ],
});

const CURRENT = 'statues/stoic-01/light/9-polished.webp';
const PREVIOUS = 'shared/light/1.webp';
let cacheDir: string;
let logs: string[];

beforeEach(async () => {
  cacheDir = await mkdtemp(join(tmpdir(), 'carved-cache-'));
  logs = [];
});

afterEach(async () => {
  await rm(cacheDir, { recursive: true, force: true });
});

const source = (fetch: DownloadFetch, timeoutMs = 1000): ReleaseFrameSource => ({
  repository: RELEASE_REPOSITORY,
  cacheDir,
  fetch,
  timeoutMs,
  token: 'test-token',
});

const load = (fetch: DownloadFetch, paths = [CURRENT, PREVIOUS], timeoutMs?: number) =>
  loadReleaseFrames(manifest, paths, source(fetch, timeoutMs), (message) => logs.push(message));

describe('releaseAssetUrl', () => {
  it('points at the flattened asset of the pack version release', () => {
    expect(releaseAssetUrl(RELEASE_REPOSITORY, manifest, CURRENT)).toBe(
      'https://github.com/adriandbf/github-carved/releases/download/pack-test-pack-v2.1.0/statues__stoic-01__light__9-polished.webp',
    );
  });

  it("points at the statue's own release for packs released per statue", () => {
    const perStatue = parseManifest({ ...manifest, releaseLayout: 'per-statue' });
    expect(releaseAssetUrl(RELEASE_REPOSITORY, perStatue, CURRENT)).toBe(
      'https://github.com/adriandbf/github-carved/releases/download/pack-test-pack-v2.1.0-stoic-01/statues__stoic-01__light__9-polished.webp',
    );
    expect(releaseAssetUrl(RELEASE_REPOSITORY, perStatue, PREVIOUS)).toContain(
      '/pack-test-pack-v2.1.0/shared__light__1.webp',
    );
  });
});

describe('loadReleaseFrames for a pack released per statue', () => {
  it('downloads from both releases and names them', async () => {
    const perStatue = parseManifest({ ...manifest, releaseLayout: 'per-statue' });
    const release = fakeRelease(perStatue);
    const loadFile = await loadReleaseFrames(
      perStatue,
      [CURRENT, PREVIOUS],
      source(release.fetch),
      (message) => logs.push(message),
    );
    expect(await loadFile(CURRENT)).toEqual(fakeFrame(CURRENT));
    expect(logs[0]).toMatch(/from pack-test-pack-v2\.1\.0, pack-test-pack-v2\.1\.0-stoic-01\.$/);
  });
});

describe('loadReleaseFrames', () => {
  it('downloads only the requested frames into the version cache on a miss', async () => {
    const release = fakeRelease(manifest);
    const loadFile = await load(release.fetch, [CURRENT, PREVIOUS, CURRENT]);
    expect(release.requests.sort()).toEqual(
      [CURRENT, PREVIOUS].map((path) => releaseAssetUrl(RELEASE_REPOSITORY, manifest, path)).sort(),
    );
    expect(await loadFile(CURRENT)).toEqual(fakeFrame(CURRENT));
    const root = packCacheRoot(cacheDir, manifest);
    expect(root).toBe(join(cacheDir, 'test-pack@2.1.0'));
    expect(await readFile(join(root, PREVIOUS))).toEqual(Buffer.from(fakeFrame(PREVIOUS)));
    expect(logs).toEqual([
      'Style pack test-pack@2.1.0: 0 of 2 frame(s) cached, downloading 2 from pack-test-pack-v2.1.0.',
    ]);
  });

  it('reads cached frames without any network on a hit', async () => {
    await load(fakeRelease(manifest).fetch);
    const loadFile = await load(noNetwork);
    expect(await loadFile(PREVIOUS)).toEqual(fakeFrame(PREVIOUS));
    expect(logs.at(-1)).toBe('Style pack test-pack@2.1.0: 2 of 2 frame(s) cached.');
  });

  it('downloads just the frames a partial cache lacks', async () => {
    const cached = join(packCacheRoot(cacheDir, manifest), PREVIOUS);
    await mkdir(dirname(cached), { recursive: true });
    await writeFile(cached, fakeFrame(PREVIOUS));
    const release = fakeRelease(manifest);
    await load(release.fetch);
    expect(release.requests).toEqual([releaseAssetUrl(RELEASE_REPOSITORY, manifest, CURRENT)]);
  });

  it('does not reuse frames cached for another pack version', async () => {
    const other = join(cacheDir, 'test-pack@2.0.0', CURRENT);
    await mkdir(dirname(other), { recursive: true });
    await writeFile(other, 'old');
    const release = fakeRelease(manifest);
    const loadFile = await load(release.fetch, [CURRENT]);
    expect(release.requests).toHaveLength(1);
    expect(await loadFile(CURRENT)).toEqual(fakeFrame(CURRENT));
  });

  it('refuses to read a frame it was not asked to fetch', async () => {
    const loadFile = await load(fakeRelease(manifest).fetch, [CURRENT]);
    await expect(loadFile(PREVIOUS)).rejects.toThrow(/wasn't downloaded/);
  });

  it('explains a missing release', async () => {
    const error = await load(fakeRelease(manifest, { published: false }).fetch).catch(
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(PackDownloadError);
    expect((error as Error).message).toMatch(
      /release pack-test-pack-v2\.1\.0 that hosts style pack test-pack@2\.1\.0 doesn't exist on adriandbf\/github-carved\. Use style_pack: geo-placeholder/,
    );
  });

  it('explains a missing asset in an existing release', async () => {
    const release = fakeRelease(manifest, { withoutAssets: [CURRENT] });
    await expect(load(release.fetch)).rejects.toThrow(
      /release pack-test-pack-v2\.1\.0 has no asset statues__stoic-01__light__9-polished\.webp/,
    );
  });

  it('stays useful when the release API cannot be reached either', async () => {
    const fetch: DownloadFetch = (url) =>
      url.startsWith('https://api.github.com/')
        ? Promise.reject(new TypeError('fetch failed'))
        : Promise.resolve(new Response(null, { status: 404 }));
    await expect(load(fetch, [CURRENT])).rejects.toThrow(
      /release pack-test-pack-v2\.1\.0 or its asset statues__stoic-01__light__9-polished\.webp .* wasn't found/,
    );
  });

  it('reports server errors with their status', async () => {
    const fetch: DownloadFetch = () => Promise.resolve(new Response(null, { status: 502 }));
    await expect(load(fetch, [CURRENT])).rejects.toThrow(/GitHub answered 502 for https:/);
  });

  it('times out a download that hangs', async () => {
    const hang: DownloadFetch = (_url, init) =>
      new Promise((_resolve, reject) => {
        init.signal.addEventListener('abort', () => reject(init.signal.reason as Error));
      });
    await expect(load(hang, [CURRENT], 20)).rejects.toThrow(
      /Timed out after 0.02s downloading https:\/\/github\.com\/.*Re-run the job/,
    );
  });

  it('reports network failures and leaves nothing in the cache', async () => {
    const offline: DownloadFetch = () => Promise.reject(new TypeError('fetch failed'));
    await expect(load(offline, [CURRENT])).rejects.toThrow(
      /Couldn't download https:\/\/github\.com\/.*: fetch failed\./,
    );
    expect(await readdir(cacheDir)).toEqual([]);
  });

  it('rejects an empty download', async () => {
    const empty: DownloadFetch = () => Promise.resolve(new Response(new Uint8Array()));
    await expect(load(empty, [CURRENT])).rejects.toThrow(/Downloaded an empty file/);
  });
});
