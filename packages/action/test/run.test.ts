import { cp, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { FIXTURES, fixtureFetch } from '@carved/fixtures';

import { parseInputs } from '../src/inputs';
import { run, type RunDependencies } from '../src/run';

const PACKS_DIR = join(import.meta.dirname, '..', '..', '..', 'packs');
let workingDir: string;
let logs: string[];

beforeEach(async () => {
  workingDir = await mkdtemp(join(tmpdir(), 'carved-action-'));
  logs = [];
});

afterEach(async () => {
  await rm(workingDir, { recursive: true, force: true });
});

const deps = (overrides: Partial<RunDependencies> = {}): RunDependencies => ({
  fetch: fixtureFetch(FIXTURES.heavy),
  packsDir: PACKS_DIR,
  workingDir,
  today: '2026-11-30',
  log: (message) => logs.push(message),
  ...overrides,
});

const config = (
  outputs = 'dist/carved-light.svg\ndist/carved-dark.svg?theme=dark\ndist/carved.svg?theme=auto',
) =>
  parseInputs(
    {
      githubUserName: 'adrian-heavy',
      githubToken: 'test-token',
      outputs,
      mode: 'auto',
      year: '',
      stylePack: 'geo-placeholder',
      caption: true,
    },
    2026,
  );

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

  it('explains when a pack has only its manifest in the checkout', async () => {
    const packs = await mkdtemp(join(tmpdir(), 'carved-packs-'));
    try {
      await cp(
        join(PACKS_DIR, 'geo-placeholder', 'manifest.json'),
        join(packs, 'geo-placeholder', 'manifest.json'),
      );
      await expect(run(config('a.svg'), deps({ packsDir: packs }))).rejects.toThrow(
        /"geo-placeholder" isn't bundled with this version of the Action yet/,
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
});
