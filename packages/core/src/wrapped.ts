import {
  addDays,
  endOfYear,
  forEachDay,
  minDate,
  parseIsoDate,
  startOfYear,
  weekday,
  type IsoDate,
} from './dates';
import { computeProgress } from './progress';
import type { CarvingRules, FinishLevel } from './rules';
import type { ContributionHistory } from './types';

const TOP_LANGUAGE_COUNT = 3;

export interface Streak {
  readonly length: number;
  readonly start: IsoDate | null;
  readonly end: IsoDate | null;
}

export interface WrappedStats {
  readonly year: number;
  readonly totalContributions: number;
  readonly commits: number;
  readonly pullRequests: number;
  readonly reviews: number;
  readonly issues: number;
  readonly restricted: number;
  readonly longestStreak: Streak;
  readonly currentStreak: Streak;
  /** Month 1–12. Null when there were no contributions. */
  readonly busiestMonth: { readonly month: number; readonly count: number } | null;
  /** Weekday 0 = Sunday … 6 = Saturday. Null when there were no contributions. */
  readonly busiestWeekday: { readonly weekday: number; readonly count: number } | null;
  readonly busiestDay: { readonly date: IsoDate; readonly count: number } | null;
  readonly topLanguages: readonly { readonly language: string; readonly commits: number }[];
  readonly repositoryCount: number;
  readonly finish: FinishLevel;
}

export interface WrappedInput {
  readonly history: ContributionHistory;
  readonly year: number;
  /** Days after this are ignored; the current streak ends here. */
  readonly asOf: IsoDate;
  readonly rules: CarvingRules;
}

const NO_STREAK: Streak = { length: 0, start: null, end: null };

/** Year-in-review stats. Ties are broken by the earliest month, weekday or day. */
export function computeWrappedStats({ history, year, asOf, rules }: WrappedInput): WrappedStats {
  const lastDay = minDate(asOf, endOfYear(year));
  const monthCounts = new Array<number>(12).fill(0);
  const weekdayCounts = new Array<number>(7).fill(0);
  let totalContributions = 0;
  let busiestDay: WrappedStats['busiestDay'] = null;
  let longestStreak = NO_STREAK;
  let run = NO_STREAK;

  forEachDay(startOfYear(year), lastDay, (date) => {
    const count = history.days[date] ?? 0;
    if (count === 0) {
      run = NO_STREAK;
      return;
    }
    totalContributions += count;
    monthCounts[parseIsoDate(date).month - 1]! += count;
    weekdayCounts[weekday(date)]! += count;
    if (!busiestDay || count > busiestDay.count) busiestDay = { date, count };
    run = { length: run.length + 1, start: run.start ?? date, end: date };
    if (run.length > longestStreak.length) longestStreak = run;
  });

  const summary = history.years[String(year)];
  const totals = summary?.totals ?? {
    commits: 0,
    pullRequests: 0,
    reviews: 0,
    issues: 0,
    restricted: 0,
  };
  const busiestMonthIndex = indexOfMax(monthCounts);
  const busiestWeekdayIndex = indexOfMax(weekdayCounts);
  const repositories = summary?.repositories ?? [];

  return {
    year,
    totalContributions,
    ...totals,
    longestStreak,
    currentStreak: currentStreak(history, lastDay),
    busiestMonth:
      busiestMonthIndex === null
        ? null
        : { month: busiestMonthIndex + 1, count: monthCounts[busiestMonthIndex] ?? 0 },
    busiestWeekday:
      busiestWeekdayIndex === null
        ? null
        : { weekday: busiestWeekdayIndex, count: weekdayCounts[busiestWeekdayIndex] ?? 0 },
    busiestDay,
    topLanguages: topLanguages(repositories),
    repositoryCount: repositories.filter((repository) => repository.commits > 0).length,
    finish:
      computeProgress({ history, year, asOf: lastDay, mode: 'wrapped', rules }).finish ?? 'rough',
  };
}

/** The streak ending on `asOf`, or on the day before if `asOf` has no contributions yet. */
export function currentStreak(history: ContributionHistory, asOf: IsoDate): Streak {
  let end = asOf;
  if (!history.days[end]) end = addDays(end, -1);
  let start: IsoDate | null = null;
  let length = 0;
  for (let date = end; history.days[date]; date = addDays(date, -1)) {
    start = date;
    length++;
  }
  return length === 0 ? NO_STREAK : { length, start, end };
}

function topLanguages(
  repositories: readonly { primaryLanguage: string | null; commits: number }[],
): WrappedStats['topLanguages'] {
  const byLanguage = new Map<string, number>();
  for (const { primaryLanguage, commits } of repositories) {
    if (primaryLanguage && commits > 0) {
      byLanguage.set(primaryLanguage, (byLanguage.get(primaryLanguage) ?? 0) + commits);
    }
  }
  return [...byLanguage]
    .sort(([nameA, a], [nameB, b]) => b - a || (nameA < nameB ? -1 : 1))
    .slice(0, TOP_LANGUAGE_COUNT)
    .map(([language, commits]) => ({ language, commits }));
}

/** Index of the first maximum, or null if every value is zero. */
function indexOfMax(values: readonly number[]): number | null {
  let best: number | null = null;
  values.forEach((value, index) => {
    if (value > 0 && (best === null || value > (values[best] ?? 0))) best = index;
  });
  return best;
}
