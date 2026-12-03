import { describe, expect, it } from 'vitest';

import {
  allFramePaths,
  ASSET_SEPARATOR,
  MANIFEST_FILE,
  packReleaseTag,
  parseManifest,
  planReleaseAssets,
  releaseAssetName,
} from '../src';

const manifest = parseManifest({
  id: 'test-pack',
  version: '1.2.3',
  stages: 4,
  frameSize: [100, 100],
  themes: ['light'],
  families: [
    {
      id: 'busts',
      branchAt: 0.3,
      sharedFrames: 'shared/{theme}/{stage}.webp',
      statues: [
        {
          id: 'stoic-01',
          name: 'The Stoic',
          frames: 'statues/stoic-01/{theme}/{stage}.webp',
          finishes: ['rough'],
          credit: { source: 'Test', license: 'CC0-1.0', url: 'https://example.com' },
        },
      ],
    },
  ],
});

describe('packReleaseTag', () => {
  it('names the release after the pack id and version', () => {
    expect(packReleaseTag(manifest)).toBe('pack-test-pack-v1.2.3');
  });
});

describe('releaseAssetName', () => {
  it.each([
    ['manifest.json', 'manifest.json'],
    ['statues/laocoon-01/light/35-rough.webp', 'statues__laocoon-01__light__35-rough.webp'],
    ['families/bust-forward/shared/dark/0.jpg', 'families__bust-forward__shared__dark__0.jpg'],
    ['a/my_file.png', 'a__my_file.png'],
  ])('flattens %j to %j', (path, name) => {
    expect(releaseAssetName(path)).toBe(name);
  });

  it('can be reversed by splitting on the separator', () => {
    const path = 'statues/laocoon-01/light/35-rough.webp';
    expect(releaseAssetName(path).split(ASSET_SEPARATOR).join('/')).toBe(path);
  });

  it.each(['a__b/c.png', 'a_/b.png', 'a/_b.png', 'a b/c.png', 'a/../b.png', '/a.png', 'é/a.png'])(
    'rejects %j, which could collide or be renamed by GitHub',
    (path) => {
      expect(() => releaseAssetName(path)).toThrow(/can't be a release asset/);
    },
  );
});

describe('planReleaseAssets', () => {
  const files = [MANIFEST_FILE, ...allFramePaths(manifest), 'shared/light/0.jpg'];

  it('refuses more files than a GitHub release can hold', () => {
    const extras = Array.from({ length: 1000 }, (_, index) => `extra/${index}.webp`);
    expect(() => planReleaseAssets(manifest, [...files, ...extras])).toThrow(/at most 1000/);
  });

  it('maps every file, sorted, including extra files such as JPEG fallbacks', () => {
    const assets = planReleaseAssets(manifest, [...files].reverse());
    expect(assets.map((asset) => asset.path)).toEqual([...files].sort());
    expect(assets).toContainEqual({
      path: 'shared/light/0.jpg',
      assetName: 'shared__light__0.jpg',
    });
    expect(new Set(assets.map((asset) => asset.assetName)).size).toBe(assets.length);
  });

  it('refuses a pack that is missing a frame its manifest needs', () => {
    expect(() =>
      planReleaseAssets(
        manifest,
        files.filter((file) => file !== 'statues/stoic-01/light/3-rough.webp'),
      ),
    ).toThrow(
      /missing 1 file\(s\) its manifest needs, e\.g\. "statues\/stoic-01\/light\/3-rough\.webp"/,
    );
  });

  it('refuses a pack without its manifest', () => {
    expect(() => planReleaseAssets(manifest, allFramePaths(manifest))).toThrow(/"manifest.json"/);
  });
});
