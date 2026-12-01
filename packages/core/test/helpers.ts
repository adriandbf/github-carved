import type { ContributionHistory, IsoDate, YearSummary } from '../src';

export function makeHistory(options: {
  createdAt?: IsoDate;
  days?: Record<IsoDate, number>;
  years?: Record<string, YearSummary>;
}): ContributionHistory {
  return {
    login: 'adrian',
    createdAt: options.createdAt ?? '2015-01-01',
    days: options.days ?? {},
    years: options.years ?? {},
  };
}

/** Puts `count` contributions on each of the given days. */
export function daysWith(count: number, dates: readonly IsoDate[]): Record<IsoDate, number> {
  return Object.fromEntries(dates.map((date) => [date, count]));
}

/** The first day of every month of `year`, e.g. 2025-01-01 … 2025-12-01. */
export function firstOfEachMonth(year: number): IsoDate[] {
  return Array.from(
    { length: 12 },
    (_, index) => `${year}-${String(index + 1).padStart(2, '0')}-01`,
  );
}
