import { cp, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { FIXTURES, fixtureFetch } from '@carved/fixtures';
import { encodeBase64 } from '@carved/render';
import { parseManifest, releaseAssetName } from '@carved/style-packs';

import { parseInputs } from '../src/inputs';
import type { DownloadFetch } from '../src/release-frames';
import { run, type RunDependencies } from '../src/run';
import { fakeFrame, fakeRelease, noNetwork, RELEASE_REPOSITORY } from './fake-release';

const PACKS_DIR = join(import.meta.dirname, '..', '..', '..', 'packs');
const PHOTOREAL = 'photoreal-marble';
let workingDir: string;
let cacheDir: string;
let logs: string[];

beforeEach(async () => {
  workingDir = await mkdtemp(join(tmpdir(), 'carved-action-'));
  cacheDir = await mkdtemp(join(tmpdir(), 'carved-cache-'));
  logs = [];
});

afterEach(async () => {
  await rm(workingDir, { recursive: true, force: true });
  await rm(cacheDir, { recursive: true, force: true });
});

const deps = (
  overrides: Partial<RunDependencies> = {},
  download: DownloadFetch = noNetwork,
): RunDependencies => ({
  fetch: fixtureFetch(FIXTURES.heavy),
  packsDir: PACKS_DIR,
  workingDir,
  today: '2026-11-30',
  log: (message) => logs.push(message),
  releases: { repository: RELEASE_REPOSITORY, cacheDir, fetch: download, timeoutMs: 1000 },
  ...overrides,
});

const config = (
  outputs = 'dist/carved-light.svg\ndist/carved-dark.svg?theme=dark\ndist/carved.svg?theme=auto',
  stylePack = 'geo-placeholder',
) =>
  parseInputs(
    {
      githubUserName: 'adrian-heavy',
      githubToken: 'test-token',
      outputs,
      mode: 'auto',
      year: '',
      stylePack,
      caption: true,
    },
    2026,
  );

/** A packs directory like the Action's checkout: the photoreal pack has only its manifest. */
async function checkoutPacks(): Promise<string> {
  const packs = await mkdtemp(join(tmpdir(), 'carved-packs-'));
  await cp(join(PACKS_DIR, 'geo-placeholder'), join(packs, 'geo-placeholder'), {
    recursive: true,
  });
  await cp(join(PACKS_DIR, PHOTOREAL, 'manifest.json'), join(packs, PHOTOREAL, 'manifest.json'));
  return packs;
}

const photorealManifest = async () =>
  parseManifest(JSON.parse(await readFile(join(PACKS_DIR, PHOTOREAL, 'manifest.json'), 'utf8')));

describe('run', () => {
  it('writes every requested SVG', async () => {
    const written = await run(config(), deps());
    expect(written.map((output) => output.path)).toEqual([
      'dist/carved-light.svg',
      'dist/carved-dark.svg',
      'dist/carved.svg',
    ]);
    const light = await readFile(join(workingDir, 'dist/carved-light.svg'), 'utf8');
    const dark = await readFile(join(workingDir, 'dist/carved-dark.svg'), 'utf8');
    expect(light).toMatch(/^<svg /);
    expect(light).toContain('theme-light');
    expect(dark).toContain('theme-dark');
    expect(logs.some((line) => line.includes('Wrote dist/carved-light.svg'))).toBe(true);
  });

  it('produces byte-identical files on repeated runs', async () => {
    await run(config('a.svg'), deps());
    const first = await readFile(join(workingDir, 'a.svg'));
    await run(config('a.svg'), deps());
    expect(await readFile(join(workingDir, 'a.svg'))).toEqual(first);
  });

  it('honours a per-file mode override', async () => {
    const [output] = await run(config('wrapped.svg?mode=wrapped'), deps());
    expect(output?.summary.mode).toBe('wrapped');
  });

  it('names the available packs when the style pack is unknown', async () => {
    await expect(run({ ...config(), stylePack: 'bronze' }, deps())).rejects.toThrow(
      /Unknown style_pack "bronze". Available: geo-placeholder/,
    );
  });

  it('renders a hosted pack from mocked release downloads, fetching only planned frames', async () => {
    const packs = await checkoutPacks();
    try {
      const manifest = await photorealManifest();
      const release = fakeRelease(manifest);
      const outputs = 'light.svg\ndark.svg?theme=dark\nwrapped.svg?theme=auto&mode=wrapped';
      const written = await run(
        config(outputs, PHOTOREAL),
        deps({ packsDir: packs }, release.fetch),
      );

      expect(written).toHaveLength(3);
      const dark = await readFile(join(workingDir, 'dark.svg'), 'utf8');
      const darkFrame = `statues/laocoon-01/dark/${written[1]?.summary.stage}.webp`;
      expect(dark).toContain(`data:image/webp;base64,${encodeBase64(fakeFrame(darkFrame))}`);

      const downloaded = release.requests.map((url) => url.slice(url.lastIndexOf('/') + 1));
      expect(new Set(downloaded).size).toBe(downloaded.length);
      expect(downloaded.length).toBeGreaterThan(0);
      expect(downloaded.length).toBeLessThanOrEqual(6);
      expect(downloaded).toContain(releaseAssetName(darkFrame));
      expect(release.requests[0]).toMatch(
        /^https:\/\/github\.com\/adriandbf\/github-carved\/releases\/download\/pack-photoreal-marble-v1\.0\.0\//,
      );

      // The next run finds every frame in the cache and renders the same bytes offline.
      await run(config(outputs, PHOTOREAL), deps({ packsDir: packs }, noNetwork));
      expect(await readFile(join(workingDir, 'dark.svg'), 'utf8')).toBe(dark);
      expect(logs.at(-4)).toMatch(/photoreal-marble@1\.0\.0: (\d+) of \1 frame\(s\) cached\.$/);
    } finally {
      await rm(packs, { recursive: true, force: true });
    }
  });

  it('fails with an actionable error when the pack release is missing', async () => {
    const packs = await checkoutPacks();
    try {
      const release = fakeRelease(await photorealManifest(), { published: false });
      await expect(
        run(config('a.svg', PHOTOREAL), deps({ packsDir: packs }, release.fetch)),
      ).rejects.toThrow(/pack-photoreal-marble-v1\.0\.0 .* doesn't exist.*geo-placeholder/);
    } finally {
      await rm(packs, { recursive: true, force: true });
    }
  });

  it('reports a missing frame clearly', async () => {
    const emptyPacks = await mkdtemp(join(tmpdir(), 'carved-packs-'));
    try {
      await cp(join(PACKS_DIR, 'geo-placeholder'), join(emptyPacks, 'geo-placeholder'), {
        recursive: true,
      });
      await rm(join(emptyPacks, 'geo-placeholder', 'statues'), { recursive: true });
      await expect(run(config('a.svg'), deps({ packsDir: emptyPacks }))).rejects.toThrow(
        /Style pack "geo-placeholder" is missing the file "statues\//,
      );
    } finally {
      await rm(emptyPacks, { recursive: true, force: true });
    }
  });

  it('passes GitHub errors through', async () => {
    const orgFetch = () =>
      Promise.resolve(
        Response.json({ data: { repositoryOwner: { __typename: 'Organization' }, user: null } }),
      );
    await expect(run(config(), deps({ fetch: orgFetch }))).rejects.toThrow(/is an organization/);
  });
});
