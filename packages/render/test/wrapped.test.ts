import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import {
  fetchContributionHistory,
  RULES_V1,
  type ContributionHistory,
  type WrappedStats,
} from '@carved/core';
import { FIXTURES, fixtureFetch, type FixtureName } from '@carved/fixtures';
import { loadManifest, type PackFileLoader } from '@carved/style-packs';

import {
  keyStages,
  planFingerprint,
  planStatue,
  planWrapped,
  renderStatuePlan,
  renderWrappedPlan,
  renderWrappedSvg,
  revealFramePaths,
  statCards,
  type CarvingPlanRequest,
} from '../src';

const PACK_DIR = join(import.meta.dirname, '..', '..', '..', 'packs', 'geo-placeholder');
const loadFile: PackFileLoader = async (path) =>
  new Uint8Array(await readFile(join(PACK_DIR, path)));
const manifest = await loadManifest(loadFile);
const MB = 1024 * 1024;

async function history(name: FixtureName): Promise<ContributionHistory> {
  const fixture = FIXTURES[name];
  return fetchContributionHistory({
    login: fixture.login,
    year: 2026,
    token: 'test',
    fetch: fixtureFetch(fixture),
  });
}

const request = async (
  overrides: Partial<CarvingPlanRequest> = {},
): Promise<CarvingPlanRequest> => ({
  history: await history('heavy'),
  year: 2026,
  asOf: '2026-12-20',
  mode: 'auto',
  theme: 'light',
  caption: true,
  manifest,
  rules: RULES_V1,
  ...overrides,
});

const emptyStats: WrappedStats = {
  year: 2026,
  totalContributions: 0,
  commits: 0,
  pullRequests: 0,
  reviews: 0,
  issues: 0,
  restricted: 0,
  longestStreak: { length: 0, start: null, end: null },
  currentStreak: { length: 0, start: null, end: null },
  busiestMonth: null,
  busiestWeekday: null,
  busiestDay: null,
  topLanguages: [],
  repositoryCount: 0,
  finish: 'rough',
};

describe('keyStages', () => {
  it('picks the block, the end of the shared rough-out, a late stage and the finish', () => {
    // 36 stages, branchAt 0.3: stages 0–10 are shared.
    expect(keyStages(manifest)).toEqual([0, 10, 25, 35]);
  });
});

describe('revealFramePaths', () => {
  it('lists every stage, ending with the finish frame', () => {
    const paths = revealFramePaths(manifest, 'sphere-01', 'dark', 'polished');
    expect(paths).toHaveLength(36);
    expect(paths[0]).toBe('families/blockform/shared/dark/0.png');
    expect(paths[35]).toBe('statues/sphere-01/dark/35-polished.png');
  });
});

describe('statCards', () => {
  it('summarizes a busy year', async () => {
    const { stats } = await planWrapped(await request());
    const cards = statCards(stats);
    expect(cards.map((card) => card.label)).toEqual([
      'Contributions',
      'Longest streak',
      'Busiest month',
      'Top language',
    ]);
    expect(cards[3]).toEqual({
      label: 'Top language',
      value: 'Rust',
      detail: 'then TypeScript · Go',
    });
    expect(cards[0]?.detail).toMatch(/^[\d,]+ commits · [\d,]+ PRs · [\d,]+ reviews$/);
  });

  it('handles a year with no contributions', () => {
    expect(statCards(emptyStats).map((card) => [card.value, card.detail])).toEqual([
      ['0', '0 commits · 0 PRs · 0 reviews'],
      ['No streak yet', 'One contribution a day starts one'],
      ['—', 'No contributions yet'],
      ['—', 'No language data'],
    ]);
  });
});

describe('planStatue', () => {
  it('plans a Wrapped from December 15 and a monthly image before it', async () => {
    expect((await planStatue(await request({ asOf: '2026-12-15' }))).plan.kind).toBe('wrapped');
    expect((await planStatue(await request({ asOf: '2026-12-14' }))).plan.kind).toBe('monthly');
  });

  it('honours an explicit mode', async () => {
    expect(
      (await planStatue(await request({ asOf: '2026-06-01', mode: 'wrapped' }))).plan.kind,
    ).toBe('wrapped');
  });

  it('changes the fingerprint when the stats change', async () => {
    const heavy = await planStatue(await request());
    const sparse = await planStatue(await request({ history: await history('sparse') }));
    expect(planFingerprint(heavy.plan)).not.toBe(planFingerprint(sparse.plan));
  });
});

describe('Wrapped SVG', () => {
  it('matches the snapshot', async () => {
    const { plan } = await planWrapped(await request({ history: await history('sparse') }));
    const fakeLoad: PackFileLoader = (path) =>
      Promise.resolve(new TextEncoder().encode(path.slice(-6)));
    expect(await renderWrappedPlan(plan, fakeLoad)).toMatchSnapshot();
  });

  it('reveals one stage per card and ends on the finish', async () => {
    const { plan, finish } = await planWrapped(await request());
    expect(plan.frames[0]?.stagePaths.at(-1)).toMatch(new RegExp(`35-${finish}\\.png$`));
    const svg = await renderStatuePlan(plan, loadFile);
    expect(svg.match(/<image/g)).toHaveLength(4);
    // Three later stages, four cards and the caption fade in.
    expect(svg.match(/class="(caption )?step"/g)?.length).toBe(3 + 4 + 1);
    expect(svg).toContain('@media (prefers-reduced-motion:reduce)');
  });

  it('is byte-identical across runs and under 1 MB even when switching themes', async () => {
    const { plan } = await planWrapped(await request({ theme: 'auto' }));
    const svg = await renderWrappedPlan(plan, loadFile);
    expect(await renderWrappedPlan(plan, loadFile)).toBe(svg);
    expect(svg.length).toBeLessThan(MB);
    expect(svg).toContain('theme-dark');
  });

  it('escapes card text', () => {
    const svg = renderWrappedSvg({
      frames: [{ theme: 'light', stages: [{ mimeType: 'image/png', bytes: Uint8Array.of(1) }] }],
      cards: [{ label: 'a<b', value: '"x"', detail: 'Adrian & co' }],
      caption: '<caption>',
      title: 'Adrian & co',
    });
    expect(svg).toContain('A&lt;B');
    expect(svg).toContain('&quot;x&quot;');
    expect(svg).toContain('Adrian &amp; co');
    expect(svg).not.toContain('<caption>');
  });
});
