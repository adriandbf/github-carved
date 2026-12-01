import { describe, expect, it } from 'vitest';

import {
  addDays,
  baselineMonthlyTotals,
  cappedContributions,
  computeProgress,
  fetchContributionHistory,
  forEachDay,
  isPastBranchPoint,
  resolveMode,
  RULES_V1,
  stageForProgress,
  yearFractionElapsed,
  yearlyGoal,
  type ContributionHistory,
} from '../src';
import { FIXTURES, fixtureFetch } from '@carved/fixtures';
import { daysWith, firstOfEachMonth, makeHistory } from './helpers';

const FLOOR_GOAL = 12 * RULES_V1.monthlyGoalFloor;

describe('yearFractionElapsed', () => {
  it('is continuous by day and reaches 1 on Dec 31', () => {
    expect(yearFractionElapsed(2026, '2026-01-01')).toBeCloseTo(1 / 365);
    expect(yearFractionElapsed(2026, '2026-07-02')).toBeCloseTo(183 / 365);
    expect(yearFractionElapsed(2026, '2026-12-31')).toBe(1);
  });

  it('handles leap years', () => {
    expect(yearFractionElapsed(2024, '2024-02-29')).toBeCloseTo(60 / 366);
    expect(yearFractionElapsed(2024, '2024-12-31')).toBe(1);
  });

  it('is 0 before the year and 1 after it', () => {
    expect(yearFractionElapsed(2026, '2025-12-31')).toBe(0);
    expect(yearFractionElapsed(2025, '2026-03-01')).toBe(1);
  });
});

describe('cappedContributions', () => {
  it('caps each day at the daily cap', () => {
    const history = makeHistory({ days: { '2026-01-01': 50, '2026-01-02': 5 } });
    expect(cappedContributions(history, '2026-01-01', '2026-12-31', RULES_V1)).toBe(25);
  });

  it('only counts days inside the range', () => {
    const history = makeHistory({ days: { '2025-12-31': 3, '2026-01-01': 4, '2026-01-03': 5 } });
    expect(cappedContributions(history, '2026-01-01', '2026-01-02', RULES_V1)).toBe(4);
  });
});

describe('yearlyGoal', () => {
  it('is 12 × the median monthly total of the previous year', () => {
    const history = makeHistory({
      days: daysWith(
        10,
        firstOfEachMonth(2025).flatMap((first) => [first, addDays(first, 1), addDays(first, 2)]),
      ),
    });
    expect(yearlyGoal(history, 2026, RULES_V1)).toBe(12 * 30);
  });

  it('never drops below the monthly floor', () => {
    const history = makeHistory({ days: daysWith(2, firstOfEachMonth(2025)) });
    expect(yearlyGoal(history, 2026, RULES_V1)).toBe(FLOOR_GOAL);
  });

  it('caps spam days in the baseline too', () => {
    const history = makeHistory({ days: daysWith(500, firstOfEachMonth(2025)) });
    expect(yearlyGoal(history, 2026, RULES_V1)).toBe(12 * RULES_V1.dailyContributionCap);
  });

  it('averages the two middle months when the count is even', () => {
    // Created 2025-03-01: ten full months, five at 10 and five at 30, so the median is 20.
    const months = firstOfEachMonth(2025).slice(2);
    const days = {
      ...daysWith(10, months.slice(0, 5)),
      ...daysWith(
        15,
        months.slice(5).flatMap((d) => [d, addDays(d, 1)]),
      ),
    };
    const history = makeHistory({ createdAt: '2025-03-01', days });
    expect(baselineMonthlyTotals(history, 2026, RULES_V1)).toHaveLength(10);
    expect(yearlyGoal(history, 2026, RULES_V1)).toBe(12 * 20);
  });

  it('skips the partial month the account was created in', () => {
    const history = makeHistory({ createdAt: '2025-03-02' });
    expect(baselineMonthlyTotals(history, 2026, RULES_V1)).toHaveLength(9);
  });

  it('uses the floor for accounts with under 3 full months of history', () => {
    // Created mid-November: only December 2025 is a full month.
    const history = makeHistory({
      createdAt: '2025-11-15',
      days: daysWith(20, ['2025-12-01', '2025-12-02']),
    });
    expect(baselineMonthlyTotals(history, 2026, RULES_V1)).toEqual([40]);
    expect(yearlyGoal(history, 2026, RULES_V1)).toBe(FLOOR_GOAL);
  });

  it('uses the floor for accounts created during the year', () => {
    expect(yearlyGoal(makeHistory({ createdAt: '2026-08-20' }), 2026, RULES_V1)).toBe(FLOOR_GOAL);
  });
});

describe('computeProgress', () => {
  const steadyBaseline = daysWith(8, firstOfEachMonth(2025)); // G = 96 (the floor)

  it('is capped by the calendar for very active users', () => {
    const history = makeHistory({
      days: { ...steadyBaseline, ...daysWith(20, ['2026-01-01', '2026-01-02', '2026-01-03']) },
    });
    const result = computeProgress({
      history,
      year: 2026,
      asOf: '2026-01-10',
      mode: 'monthly',
      rules: RULES_V1,
    });
    expect(result.activityScore).toBeCloseTo(60 / 96);
    expect(result.progress).toBeCloseTo(10 / 365);
    expect(result.finish).toBeNull();
  });

  it('is limited by activity for quiet users', () => {
    const history = makeHistory({ days: { ...steadyBaseline, '2026-03-01': 12 } });
    const result = computeProgress({
      history,
      year: 2026,
      asOf: '2026-11-30',
      mode: 'monthly',
      rules: RULES_V1,
    });
    expect(result.goal).toBe(96);
    expect(result.contributionsYtd).toBe(12);
    expect(result.progress).toBeCloseTo(12 / 96);
  });

  it('lets a user catch up after a slow start', () => {
    const lateBurst = Array.from({ length: 10 }, (_, index) => addDays('2026-06-01', index));
    const history = makeHistory({ days: { ...steadyBaseline, ...daysWith(20, lateBurst) } });
    const before = computeProgress({
      history,
      year: 2026,
      asOf: '2026-05-31',
      mode: 'monthly',
      rules: RULES_V1,
    });
    const after = computeProgress({
      history,
      year: 2026,
      asOf: '2026-06-10',
      mode: 'monthly',
      rules: RULES_V1,
    });
    expect(before.progress).toBe(0);
    expect(after.progress).toBeCloseTo(yearFractionElapsed(2026, '2026-06-10'));
  });

  it('ignores contributions after asOf', () => {
    const history = makeHistory({ days: { '2026-01-01': 5, '2026-02-01': 5 } });
    const result = computeProgress({
      history,
      year: 2026,
      asOf: '2026-01-15',
      mode: 'monthly',
      rules: RULES_V1,
    });
    expect(result.contributionsYtd).toBe(5);
  });

  it('is 0 for a user with no contributions', () => {
    const result = computeProgress({
      history: makeHistory({}),
      year: 2026,
      asOf: '2026-11-30',
      mode: 'monthly',
      rules: RULES_V1,
    });
    expect(result.progress).toBe(0);
  });

  it.each([
    [90, 'polished'],
    [50, 'worked'],
    [10, 'rough'],
    [0, 'rough'],
  ] as const)(
    'forces P to 1 in Wrapped mode; %i of 96 contributions gives a %s finish',
    (total, finish) => {
      const days = daysWith(
        1,
        Array.from({ length: total }, (_, index) => addDays('2026-01-01', index)),
      );
      const history = makeHistory({ days: { ...steadyBaseline, ...days } });
      const result = computeProgress({
        history,
        year: 2026,
        asOf: '2026-12-31',
        mode: 'wrapped',
        rules: RULES_V1,
      });
      expect(result.progress).toBe(1);
      expect(result.finish).toBe(finish);
    },
  );

  it('never moves backwards over the year for any fixture', async () => {
    for (const fixture of Object.values(FIXTURES)) {
      const history: ContributionHistory = await fetchContributionHistory({
        login: fixture.login,
        year: 2026,
        token: 'test',
        fetch: fixtureFetch(fixture),
      });
      let previous = 0;
      forEachDay('2026-01-01', '2026-12-31', (asOf) => {
        const { progress } = computeProgress({
          history,
          year: 2026,
          asOf,
          mode: 'monthly',
          rules: RULES_V1,
        });
        expect(progress).toBeGreaterThanOrEqual(previous);
        previous = progress;
      });
    }
  });
});

describe('stageForProgress', () => {
  it.each([
    [0, 0],
    [0.5, 17],
    [0.999, 34],
    [1, 35],
    [-0.2, 0],
    [1.5, 35],
  ])('maps progress %d to stage %i of 36', (progress, stage) => {
    expect(stageForProgress(progress, 36)).toBe(stage);
  });

  it('always shows stage 0 for a single-stage pack', () => {
    expect(stageForProgress(1, 1)).toBe(0);
  });

  it.each([0, 2.5, -1])('rejects stage count %d', (count) => {
    expect(() => stageForProgress(0.5, count)).toThrow(/Stage count/);
  });
});

describe('isPastBranchPoint', () => {
  it('switches from shared frames at branchAt', () => {
    expect(isPastBranchPoint(0.29, 0.3)).toBe(false);
    expect(isPastBranchPoint(0.3, 0.3)).toBe(true);
  });
});

describe('resolveMode', () => {
  it('switches auto to Wrapped from Dec 15', () => {
    expect(resolveMode('auto', 2026, '2026-12-14', RULES_V1)).toBe('monthly');
    expect(resolveMode('auto', 2026, '2026-12-15', RULES_V1)).toBe('wrapped');
  });

  it('treats past years as Wrapped and future years as monthly', () => {
    expect(resolveMode('auto', 2025, '2026-03-01', RULES_V1)).toBe('wrapped');
    expect(resolveMode('auto', 2027, '2026-03-01', RULES_V1)).toBe('monthly');
  });

  it('passes explicit modes through', () => {
    expect(resolveMode('monthly', 2025, '2026-03-01', RULES_V1)).toBe('monthly');
    expect(resolveMode('wrapped', 2026, '2026-03-01', RULES_V1)).toBe('wrapped');
  });
});
