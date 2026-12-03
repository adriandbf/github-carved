import { cp, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { FIXTURES, fixtureFetch } from '@carved/fixtures';
import { encodeBase64 } from '@carved/render';
import { allFramePaths, parseManifest, releaseAssetName } from '@carved/style-packs';

import { parseInputs } from '../src/inputs';
import type { DownloadFetch } from '../src/release-frames';
import type { CommandRunner } from '../src/media';
import { run, type RunDependencies } from '../src/run';
import { fakeRepo } from './fake-repo';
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
  runCommand: fakeFfmpeg().run,
  tempDir: workingDir,
  repo: null,
  ...overrides,
});

/**
 * Stands in for ffmpeg and fc-match: records each call with the files in its working
 * directory (ffmpeg's inputs), and writes a stub file at ffmpeg's output path.
 */
function fakeFfmpeg(options: { installed?: boolean; fails?: boolean } = {}) {
  const calls: { command: string; args: readonly string[]; files: Record<string, string> }[] = [];
  const run: CommandRunner = async (command, args, { cwd }) => {
    const files: Record<string, string> = {};
    for (const name of await readdir(cwd).catch(() => [])) {
      if (name.endsWith('.txt')) files[name] = await readFile(join(cwd, name), 'utf8');
      else files[name] = '';
    }
    calls.push({ command, args, files });
    if (command !== 'ffmpeg' || options.installed === false)
      return { code: 127, stdout: '', stderr: 'not found' };
    if (args[0] === '-version') return { code: 0, stdout: 'ffmpeg version 8', stderr: '' };
    if (options.fails) return { code: 1, stdout: '', stderr: 'Invalid filter graph' };
    await writeFile(args.at(-1)!, 'stub media');
    return { code: 0, stdout: '', stderr: '' };
  };
  return { run, calls };
}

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
      pushToBranch: '',
      updateReadme: false,
      statue: '',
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

      const downloaded = release.requests.map((url) => url.slice(url.lastIndexOf('/') + 1));
      expect(new Set(downloaded).size).toBe(downloaded.length);
      // Per monthly SVG: last month's frame plus this month's at every sway angle.
      // The Wrapped one adds 4 key stages × 2 themes.
      const perMonthly = 1 + manifest.angles.length;
      expect(downloaded.length).toBeLessThanOrEqual(2 * perMonthly + 8);

      const stage = String(written[1]?.summary.stage);
      const darkSway = allFramePaths(manifest).filter(
        (path) =>
          path.startsWith(`statues/laocoon-01/dark/${stage}`) &&
          downloaded.includes(releaseAssetName(path)),
      );
      expect(darkSway).toHaveLength(manifest.angles.length);
      for (const frame of darkSway)
        expect(dark).toContain(`data:image/webp;base64,${encodeBase64(fakeFrame(frame))}`);
      expect(release.requests[0]).toContain(
        `/releases/download/pack-photoreal-marble-v${manifest.version}/`,
      );

      // The next run finds every frame in the cache and renders the same bytes offline.
      await run(config(outputs, PHOTOREAL), deps({ packsDir: packs }, noNetwork));
      expect(await readFile(join(workingDir, 'dark.svg'), 'utf8')).toBe(dark);
      expect(logs.at(-4)).toMatch(
        new RegExp(`photoreal-marble@${manifest.version}: (\\d+) of \\1 frame\\(s\\) cached\\.$`),
      );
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
      ).rejects.toThrow(
        /pack-photoreal-marble-v\d+\.\d+\.\d+(-[a-z0-9-]+)? .* doesn't exist.*geo-placeholder/,
      );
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

  it('writes the Wrapped README SVG from December 15', async () => {
    const [output] = await run(config('dist/carved.svg'), deps({ today: '2026-12-20' }));
    expect(output?.summary.mode).toBe('wrapped');
    const svg = await readFile(join(workingDir, 'dist/carved.svg'), 'utf8');
    expect(svg).toContain('>CONTRIBUTIONS</text>');
    expect(svg.match(/<image/g)).toHaveLength(4);
  });

  it('builds the share image from the final frame, the stats and the caption', async () => {
    const ffmpeg = fakeFfmpeg();
    const [output] = await run(
      config('dist/share.png?theme=dark'),
      deps({ runCommand: ffmpeg.run }),
    );
    expect(output?.summary.mode).toBe('wrapped');
    expect(await readFile(join(workingDir, 'dist/share.png'), 'utf8')).toBe('stub media');
    const call = ffmpeg.calls.find((entry) => entry.args.includes('-filter_complex'))!;
    expect(call.args).toContain('color=c=0x15171b:s=1200x630:d=1');
    expect(call.files['statue.png']).toBe('');
    expect(Object.values(call.files)).toContain("adrian-heavy's 2026");
    expect(Object.values(call.files)).toContain('CONTRIBUTIONS');
    // Without fc-match, text falls back to the default font family.
    expect(call.args.join(' ')).toContain('font=Sans');
  });

  it.each(['gif', 'mp4'] as const)('builds the %s reveal from every stage', async (kind) => {
    const ffmpeg = fakeFfmpeg();
    await run(config(`dist/reveal.${kind}`), deps({ runCommand: ffmpeg.run }));
    const call = ffmpeg.calls.find((entry) => entry.args.includes('stage-%03d.png'))!;
    expect(Object.keys(call.files).filter((name) => name.startsWith('stage-'))).toHaveLength(36);
    expect(call.files['stage-035.png']).toBe('');
    expect(call.args.at(-1)).toBe(join(workingDir, `dist/reveal.${kind}`));
    expect(call.args).toContain(kind === 'mp4' ? 'libx264' : '-loop');
  });

  it('explains how to install ffmpeg when it is missing', async () => {
    await expect(
      run(config('dist/share.png'), deps({ runCommand: fakeFfmpeg({ installed: false }).run })),
    ).rejects.toThrow(/sudo apt-get install -y ffmpeg/);
  });

  it('reports ffmpeg failures with its error output', async () => {
    await expect(
      run(config('dist/reveal.gif'), deps({ runCommand: fakeFfmpeg({ fails: true }).run })),
    ).rejects.toThrow(/could not make the reveal gif: Invalid filter graph/);
  });

  it('does not need ffmpeg for SVG-only runs', async () => {
    const ffmpeg = fakeFfmpeg({ installed: false });
    await run(config('dist/carved.svg'), deps({ runCommand: ffmpeg.run }));
    expect(ffmpeg.calls).toHaveLength(0);
  });

  it('publishes the outputs to the branch and keeps the README section current', async () => {
    const repo = fakeRepo({ readme: '# Hi Adrian\n' });
    const cfg = {
      ...config('dist/carved-light.svg\ndist/carved-dark.svg?theme=dark'),
      pushToBranch: 'output',
      updateReadme: true,
    };
    await run(cfg, deps({ repo: repo.api }));
    const published = repo.branch('output');
    expect(Object.keys(published ?? {}).sort()).toEqual(['carved-dark.svg', 'carved-light.svg']);
    expect(published?.['carved-light.svg']).toBe(
      await readFile(join(workingDir, 'dist/carved-light.svg'), 'utf8'),
    );
    expect(repo.readme()).toContain(
      'srcset="https://raw.githubusercontent.com/adrian/adrian/output/carved-dark.svg"',
    );
    expect(logs.some((line) => line.startsWith('Published 2 file(s) to output'))).toBe(true);

    // The same day's run publishes nothing new and leaves the README alone.
    await run(cfg, deps({ repo: repo.api }));
    expect(repo.commitCount('output')).toBe(1);
    expect(logs.at(-2)).toBe('output already has these images; nothing to publish.');
    expect(logs.at(-1)).toBe('The README image section is up to date.');
  });

  it('explains how to run without publishing outside GitHub Actions', async () => {
    await expect(
      run({ ...config('a.svg'), pushToBranch: 'output' }, deps({ repo: null })),
    ).rejects.toThrow(/push_to_branch only works inside GitHub Actions/);
  });

  it('carves the statue the user chose', async () => {
    const [output] = await run({ ...config('a.svg'), statue: 'spire-01' }, deps());
    expect(output?.summary.statueId).toBe('spire-01');
    await expect(run({ ...config('a.svg'), statue: 'zeus-09' }, deps())).rejects.toThrow(
      /Unknown statue "zeus-09"/,
    );
  });
});
