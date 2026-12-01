import type { IsoDate } from './dates';

export interface RepositoryContribution {
  /** `owner/name`. */
  readonly name: string;
  readonly primaryLanguage: string | null;
  readonly commits: number;
}

export interface YearTotals {
  readonly commits: number;
  readonly pullRequests: number;
  readonly reviews: number;
  readonly issues: number;
  /** Private contributions the token cannot see in detail. */
  readonly restricted: number;
}

export interface YearSummary {
  readonly year: number;
  readonly totals: YearTotals;
  readonly repositories: readonly RepositoryContribution[];
}

/**
 * The normalized input to every calculation in core. It is plain JSON so the
 * hosted endpoint can cache it as-is.
 */
export interface ContributionHistory {
  /** Canonical login as GitHub returns it (handles renames and casing). */
  readonly login: string;
  /** UTC calendar date the account was created. */
  readonly createdAt: IsoDate;
  /** Daily contribution counts. Days that are absent had no contributions. */
  readonly days: Readonly<Record<IsoDate, number>>;
  /** Per-year totals, keyed by the year as a string. */
  readonly years: Readonly<Record<string, YearSummary>>;
}
