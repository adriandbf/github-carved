import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { fetchContributionHistory, RULES_V1, type ContributionHistory } from '@carved/core';
import { FIXTURES, fixtureFetch, type FixtureName } from '@carved/fixtures';
import { loadManifest, type PackFileLoader } from '@carved/style-packs';

import {
  endOfPreviousMonth,
  planCarving,
  planFingerprint,
  planPlaceholder,
  progressPercent,
  renderCarving,
  renderPlan,
  type CarvingRequest,
} from '../src';

const PACK_DIR = join(import.meta.dirname, '..', '..', '..', 'packs', 'geo-placeholder');
const loadFile: PackFileLoader = async (path) =>
  new Uint8Array(await readFile(join(PACK_DIR, path)));
const manifest = await loadManifest(loadFile);
const KB = 1024;

async function history(name: FixtureName): Promise<ContributionHistory> {
  const fixture = FIXTURES[name];
  return fetchContributionHistory({
    login: fixture.login,
    year: 2026,
    token: 'test',
    fetch: fixtureFetch(fixture),
  });
}

async function carve(overrides: Partial<CarvingRequest> & { history: ContributionHistory }) {
  return renderCarving({
    year: 2026,
    asOf: '2026-11-30',
    mode: 'monthly',
    theme: 'light',
    caption: true,
    manifest,
    loadFile,
    rules: RULES_V1,
    ...overrides,
  });
}

describe('renderCarving', () => {
  it('crossfades from last month to this month and names the revealed statue', async () => {
    const { svg, summary } = await carve({ history: await history('heavy') });
    expect(summary.stage).toBe(Math.floor((334 / 365) * 35));
    expect(summary.previousStage).toBe(Math.floor((304 / 365) * 35));
    expect(summary.statueName).not.toBeNull();
    expect(svg).toContain(`2026 · 91% carved · ${summary.statueName}`);
    expect(svg.match(/<image/g)).toHaveLength(2);
  });

  it('keeps the statue a secret before the branch point', async () => {
    const { svg, summary } = await carve({ history: await history('heavy'), asOf: '2026-02-15' });
    expect(summary.statueName).toBeNull();
    expect(svg).toContain('2026 · 12% carved</text>');
  });

  it('shows an untouched block for a user with no contributions', async () => {
    const { summary } = await carve({ history: await history('zero') });
    expect(summary).toMatchObject({ stage: 0, previousStage: 0, progress: 0 });
  });

  it('reveals the statue with a finish in Wrapped mode', async () => {
    const { svg, summary } = await carve({
      history: await history('sparse'),
      asOf: '2026-12-20',
      mode: 'auto',
    });
    expect(summary).toMatchObject({
      mode: 'wrapped',
      stage: 35,
      finish: expect.any(String) as string,
    });
    expect(svg).toContain(`2026 · revealed · ${summary.statueName} · ${summary.finish} finish`);
  });

  it('is byte-identical across runs', async () => {
    const input = { history: await history('sparse') };
    expect((await carve(input)).svg).toBe((await carve(input)).svg);
  });

  it('stays within the size budget', async () => {
    const heavy = await history('heavy');
    const monthly = await carve({ history: heavy });
    const switching = await carve({ history: heavy, theme: 'auto' });
    expect(monthly.svg.length).toBeLessThan(400 * KB);
    expect(switching.svg.length).toBeLessThan(1024 * KB);
  });

  it('renders past years as fully revealed', async () => {
    const { summary } = await carve({
      history: await history('heavy'),
      year: 2025,
      asOf: '2026-11-30',
      mode: 'auto',
    });
    expect(summary).toMatchObject({ mode: 'wrapped', stage: 35 });
  });
});

describe('endOfPreviousMonth', () => {
  it.each([
    ['2026-11-30', '2026-10-31'],
    ['2026-03-01', '2026-02-28'],
    ['2024-03-15', '2024-02-29'],
    ['2026-01-10', '2025-12-31'],
  ])('%s → %s', (date, expected) => {
    expect(endOfPreviousMonth(date)).toBe(expected);
  });
});

describe('progressPercent', () => {
  it('rounds down so only full progress reads 100%', () => {
    expect(progressPercent(335 / 365)).toBe(91);
    expect(progressPercent(0.999)).toBe(99);
    expect(progressPercent(1)).toBe(100);
  });
});

describe('planCarving', () => {
  it('produces the same plan fingerprint for the same inputs and a new one next month', async () => {
    const input = {
      history: await history('heavy'),
      year: 2026,
      mode: 'monthly',
      theme: 'light',
      caption: true,
      manifest,
      rules: RULES_V1,
    } as const;
    const november = await planCarving({ ...input, asOf: '2026-11-30' });
    const again = await planCarving({ ...input, asOf: '2026-11-30' });
    const december = await planCarving({ ...input, asOf: '2026-12-01' });
    expect(planFingerprint(again.plan)).toBe(planFingerprint(november.plan));
    expect(planFingerprint(december.plan)).not.toBe(planFingerprint(november.plan));
  });

  it('renders the same SVG as renderCarving', async () => {
    const input = {
      history: await history('sparse'),
      year: 2026,
      asOf: '2026-11-30',
      mode: 'monthly',
      theme: 'auto',
      caption: true,
      manifest,
      rules: RULES_V1,
    } as const;
    const { plan } = await planCarving(input);
    expect(await renderPlan(plan, loadFile)).toBe(
      (await renderCarving({ ...input, loadFile })).svg,
    );
  });
});

describe('planPlaceholder', () => {
  it('shows the untouched block with a message and no overlay', async () => {
    const plan = planPlaceholder({ manifest, theme: 'dark', message: 'Block awaiting the chisel' });
    expect(plan.frames).toEqual([
      { theme: 'dark', previousPath: null, currentPath: 'families/blockform/shared/dark/0.png' },
    ]);
    const svg = await renderPlan(plan, loadFile);
    expect(svg).toContain('>Block awaiting the chisel</text>');
    expect(svg).not.toContain('class="chip');
  });
});
