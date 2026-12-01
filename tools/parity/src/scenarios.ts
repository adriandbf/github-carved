import {
  computeProgress,
  computeWrappedStats,
  fetchContributionHistory,
  resolveMode,
  RULES_V1,
  stageForProgress,
  statueIndex,
} from '@carved/core';
import { FIXTURES, fixtureFetch } from '@carved/fixtures';

const YEAR = 2026;
const STAGE_COUNT = 36;
const STATUE_COUNT = 3;
const AS_OF_DATES = [
  '2026-01-01',
  '2026-02-28',
  '2026-04-15',
  '2026-07-01',
  '2026-11-30',
  '2026-12-20',
];
const ASSIGNMENT_NAMES = ['adrian', 'Adrian', 'adrian-heavy', 'a', 'adrian-sparse'];

/**
 * Exercises every public calculation in core over the fixtures. Runs
 * unchanged on Node and workerd; the two results must be identical.
 */
export async function runScenarios(): Promise<unknown> {
  const fixtures = [];
  for (const [name, fixture] of Object.entries(FIXTURES)) {
    const history = await fetchContributionHistory({
      login: fixture.login,
      year: YEAR,
      token: 'fixture-token',
      fetch: fixtureFetch(fixture),
    });
    const progress = AS_OF_DATES.map((asOf) => {
      const mode = resolveMode('auto', YEAR, asOf, RULES_V1);
      const result = computeProgress({ history, year: YEAR, asOf, mode, rules: RULES_V1 });
      return { asOf, ...result, stage: stageForProgress(result.progress, STAGE_COUNT) };
    });
    const wrapped = computeWrappedStats({
      history,
      year: YEAR,
      asOf: '2026-12-31',
      rules: RULES_V1,
    });
    fixtures.push({ name, history, progress, wrapped });
  }
  const assignments = [];
  for (const username of ASSIGNMENT_NAMES) {
    for (const year of [2024, 2025, 2026]) {
      assignments.push({ username, year, index: await statueIndex(username, year, STATUE_COUNT) });
    }
  }
  return { fixtures, assignments };
}
