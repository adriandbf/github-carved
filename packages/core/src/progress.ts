import {
  addDays,
  daysInYear,
  dayOfYear,
  endOfYear,
  forEachDay,
  formatIsoDate,
  minDate,
  parseIsoDate,
  startOfYear,
  type IsoDate,
} from './dates';
import { CarvedError } from './errors';
import { finishLevelFor, type CarvingRules, type FinishLevel } from './rules';
import type { ContributionHistory } from './types';

export type CarveMode = 'monthly' | 'wrapped';
export type RequestedMode = CarveMode | 'auto';

const MONTHS_PER_YEAR = 12;

export interface ProgressInput {
  readonly history: ContributionHistory;
  readonly year: number;
  /** The day the image is generated for. */
  readonly asOf: IsoDate;
  readonly mode: CarveMode;
  readonly rules: CarvingRules;
}

export interface Progress {
  readonly year: number;
  readonly mode: CarveMode;
  /** T: fraction of the calendar year elapsed. */
  readonly timeFraction: number;
  /** G: the yearly contribution goal. */
  readonly goal: number;
  /** C_ytd: capped contributions from Jan 1 through `asOf`. */
  readonly contributionsYtd: number;
  /** min(1, C_ytd / G). */
  readonly activityScore: number;
  /** P: carving progress, 0–1. Forced to 1 in Wrapped mode. */
  readonly progress: number;
  /** Finish of the final frame. Only set in Wrapped mode. */
  readonly finish: FinishLevel | null;
}

/**
 * P = min(T, C_ytd / G). The calendar caps progress so nobody gets ahead of
 * the year, while activity relative to the user's own baseline fills it.
 */
export function computeProgress({ history, year, asOf, mode, rules }: ProgressInput): Progress {
  const timeFraction = yearFractionElapsed(year, asOf);
  const goal = yearlyGoal(history, year, rules);
  const contributionsYtd = cappedContributions(
    history,
    startOfYear(year),
    minDate(asOf, endOfYear(year)),
    rules,
  );
  const activityScore = Math.min(1, contributionsYtd / goal);
  const isWrapped = mode === 'wrapped';
  return {
    year,
    mode,
    timeFraction,
    goal,
    contributionsYtd,
    activityScore,
    progress: isWrapped ? 1 : Math.min(timeFraction, activityScore),
    finish: isWrapped ? finishLevelFor(activityScore, rules) : null,
  };
}

/** T(t): 0 before the year starts, 1 from Dec 31 on, otherwise elapsed days / days in year. */
export function yearFractionElapsed(year: number, asOf: IsoDate): number {
  const asOfYear = parseIsoDate(asOf).year;
  if (asOfYear < year) return 0;
  if (asOfYear > year) return 1;
  return dayOfYear(asOf) / daysInYear(year);
}

/** Sum of daily contributions over [from, to], each day capped at the rules' daily cap. */
export function cappedContributions(
  history: ContributionHistory,
  from: IsoDate,
  to: IsoDate,
  rules: CarvingRules,
): number {
  let total = 0;
  forEachDay(from, to, (date) => {
    total += Math.min(history.days[date] ?? 0, rules.dailyContributionCap);
  });
  return total;
}

/**
 * G = 12 × max(floor, median monthly total). The baseline is the full months
 * before Jan 1 of `year`, so the goal stays fixed all year and a statue never
 * loses progress it has already shown.
 */
export function yearlyGoal(
  history: ContributionHistory,
  year: number,
  rules: CarvingRules,
): number {
  const monthlyTotals = baselineMonthlyTotals(history, year, rules);
  const baseline =
    monthlyTotals.length < rules.minHistoryMonths
      ? rules.monthlyGoalFloor
      : Math.max(rules.monthlyGoalFloor, median(monthlyTotals));
  return MONTHS_PER_YEAR * baseline;
}

/** Capped totals for the baseline months in which the account existed for the whole month. */
export function baselineMonthlyTotals(
  history: ContributionHistory,
  year: number,
  rules: CarvingRules,
): number[] {
  const totals: number[] = [];
  for (let offset = rules.baselineMonths; offset >= 1; offset--) {
    const monthIndex = year * MONTHS_PER_YEAR - offset;
    const firstDay = firstDayOfMonth(monthIndex);
    if (firstDay < history.createdAt) continue;
    const lastDay = addDays(firstDayOfMonth(monthIndex + 1), -1);
    totals.push(cappedContributions(history, firstDay, lastDay, rules));
  }
  return totals;
}

/** Stage index to show: floor(P × (S − 1)). */
export function stageForProgress(progress: number, stageCount: number): number {
  if (!Number.isInteger(stageCount) || stageCount < 1) {
    throw new CarvedError(
      'INVALID_INPUT',
      `Stage count must be a positive integer, got ${stageCount}.`,
    );
  }
  const clamped = Math.min(1, Math.max(0, progress));
  return Math.floor(clamped * (stageCount - 1));
}

/** Whether a family's specific statue is shown yet, rather than its shared rough-out. */
export function isPastBranchPoint(progress: number, branchAt: number): boolean {
  return progress >= branchAt;
}

/** Resolves `auto`: past years and dates from the Wrapped start onwards are Wrapped. */
export function resolveMode(
  requested: RequestedMode,
  year: number,
  asOf: IsoDate,
  rules: CarvingRules,
): CarveMode {
  if (requested !== 'auto') return requested;
  const wrappedStart = formatIsoDate({ year, ...rules.wrappedStart });
  return asOf >= wrappedStart ? 'wrapped' : 'monthly';
}

/** `monthIndex` counts months from year 0, so year × 12 is January of that year. */
function firstDayOfMonth(monthIndex: number): IsoDate {
  const year = Math.floor(monthIndex / MONTHS_PER_YEAR);
  const month = (monthIndex % MONTHS_PER_YEAR) + 1;
  return formatIsoDate({ year, month, day: 1 });
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const upper = sorted[middle] ?? 0;
  if (sorted.length % 2 === 1) return upper;
  return ((sorted[middle - 1] ?? 0) + upper) / 2;
}

/**
 * How lively the last few weeks were compared with the user's usual month:
 * capped contributions in the last `rules.effortWindowDays` days over a month's
 * share of the yearly goal. 1 means a typical month; 0 means nothing recent.
 */
export function recentEffort(
  history: ContributionHistory,
  year: number,
  asOf: IsoDate,
  rules: CarvingRules,
): number {
  const end = minDate(asOf, endOfYear(year));
  const start = addDays(end, 1 - rules.effortWindowDays);
  const monthlyGoal = yearlyGoal(history, year, rules) / MONTHS_PER_YEAR;
  return cappedContributions(history, start, end, rules) / monthlyGoal;
}
