import { describe, expect, it } from 'vitest';

import {
  computeWrappedStats,
  currentStreak,
  fetchContributionHistory,
  RULES_V1,
  type YearSummary,
} from '../src';
import { FIXTURES, fixtureFetch } from '@carved/fixtures';
import { makeHistory } from './helpers';

const summary = (repositories: YearSummary['repositories']): YearSummary => ({
  year: 2026,
  totals: { commits: 40, pullRequests: 3, reviews: 2, issues: 1, restricted: 4 },
  repositories,
});

describe('computeWrappedStats', () => {
  it('handles a year with zero contributions', () => {
    const stats = computeWrappedStats({
      history: makeHistory({}),
      year: 2026,
      asOf: '2026-12-31',
      rules: RULES_V1,
    });
    expect(stats).toEqual({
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
    });
  });

  it('finds the longest streak', () => {
    const days = {
      '2026-01-01': 1,
      '2026-01-02': 1,
      '2026-01-03': 1,
      '2026-01-05': 1,
      '2026-01-06': 2,
      '2026-01-07': 1,
      '2026-01-08': 1,
      '2026-01-09': 1,
    };
    const stats = computeWrappedStats({
      history: makeHistory({ days }),
      year: 2026,
      asOf: '2026-12-31',
      rules: RULES_V1,
    });
    expect(stats.longestStreak).toEqual({ length: 5, start: '2026-01-05', end: '2026-01-09' });
    expect(stats.totalContributions).toBe(9);
  });

  it('breaks ties by the earliest month, weekday and day', () => {
    // 2026-01-05 is a Monday, 2026-02-03 a Tuesday.
    const days = { '2026-01-05': 5, '2026-02-03': 5 };
    const stats = computeWrappedStats({
      history: makeHistory({ days }),
      year: 2026,
      asOf: '2026-12-31',
      rules: RULES_V1,
    });
    expect(stats.busiestMonth).toEqual({ month: 1, count: 5 });
    expect(stats.busiestWeekday).toEqual({ weekday: 1, count: 5 });
    expect(stats.busiestDay).toEqual({ date: '2026-01-05', count: 5 });
  });

  it('handles Feb 29 in a leap year', () => {
    const days = { '2024-02-28': 1, '2024-02-29': 9, '2024-03-01': 1 };
    const stats = computeWrappedStats({
      history: makeHistory({ days }),
      year: 2024,
      asOf: '2024-12-31',
      rules: RULES_V1,
    });
    expect(stats.longestStreak).toEqual({ length: 3, start: '2024-02-28', end: '2024-03-01' });
    expect(stats.busiestDay).toEqual({ date: '2024-02-29', count: 9 });
    expect(stats.busiestMonth).toEqual({ month: 2, count: 10 });
  });

  it('ignores days after asOf and outside the year', () => {
    const days = { '2025-12-31': 7, '2026-01-01': 1, '2026-06-01': 3 };
    const stats = computeWrappedStats({
      history: makeHistory({ days }),
      year: 2026,
      asOf: '2026-05-31',
      rules: RULES_V1,
    });
    expect(stats.totalContributions).toBe(1);
  });

  it('ranks the top 3 languages by commit contributions, skipping unknown languages', () => {
    const history = makeHistory({
      years: {
        '2026': summary([
          { name: 'adrian/a', primaryLanguage: 'Go', commits: 5 },
          { name: 'adrian/b', primaryLanguage: 'TypeScript', commits: 10 },
          { name: 'adrian/c', primaryLanguage: 'Go', commits: 6 },
          { name: 'adrian/d', primaryLanguage: null, commits: 50 },
          { name: 'adrian/e', primaryLanguage: 'Rust', commits: 10 },
          { name: 'adrian/f', primaryLanguage: 'Python', commits: 1 },
        ]),
      },
    });
    const stats = computeWrappedStats({ history, year: 2026, asOf: '2026-12-31', rules: RULES_V1 });
    expect(stats.topLanguages).toEqual([
      { language: 'Go', commits: 11 },
      { language: 'Rust', commits: 10 },
      { language: 'TypeScript', commits: 10 },
    ]);
    expect(stats.repositoryCount).toBe(6);
    expect(stats.commits).toBe(40);
    expect(stats.restricted).toBe(4);
  });

  it('reports no contributions before an account created mid-year', async () => {
    const history = await fetchContributionHistory({
      login: FIXTURES.new.login,
      year: 2026,
      token: 'test',
      fetch: fixtureFetch(FIXTURES.new),
    });
    const stats = computeWrappedStats({ history, year: 2026, asOf: '2026-12-31', rules: RULES_V1 });
    expect(stats.totalContributions).toBeGreaterThan(0);
    expect(Object.keys(history.days).every((date) => date >= '2026-08-20')).toBe(true);
    expect(stats.longestStreak.start! >= '2026-08-20').toBe(true);
  });
});

describe('currentStreak', () => {
  const days = { '2025-12-30': 1, '2025-12-31': 2, '2026-01-01': 1 };

  it('counts back from asOf, across years', () => {
    expect(currentStreak(makeHistory({ days }), '2026-01-01')).toEqual({
      length: 3,
      start: '2025-12-30',
      end: '2026-01-01',
    });
  });

  it('keeps the streak alive when asOf has no contributions yet', () => {
    expect(currentStreak(makeHistory({ days }), '2026-01-02')).toEqual({
      length: 3,
      start: '2025-12-30',
      end: '2026-01-01',
    });
  });

  it('is empty once a full day is missed', () => {
    expect(currentStreak(makeHistory({ days }), '2026-01-03')).toEqual({
      length: 0,
      start: null,
      end: null,
    });
  });
});
