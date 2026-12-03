import {
  addDays,
  endOfYear,
  formatIsoDate,
  forEachDay,
  minDate,
  startOfYear,
  weekday,
  type IsoDate,
} from './dates';
import type { CarvingRules } from './rules';
import type { ContributionHistory } from './types';

/** How someone contributes, read from the first months of the year. */
export const CONTRIBUTOR_STYLES = ['steady', 'sprinter', 'weekender', 'quiet'] as const;
export type ContributorStyle = (typeof CONTRIBUTOR_STYLES)[number];

export interface ContributorProfile {
  readonly style: ContributorStyle;
  /** Contributions in the window (uncapped). */
  readonly total: number;
  /** Share of the window's days with at least one contribution. */
  readonly activeShare: number;
  /** Share of the window's contributions made on Saturdays and Sundays. */
  readonly weekendShare: number;
}

const DECEMBER = 12;
const SATURDAY = 6;
const SUNDAY = 0;

/**
 * Reads a contributor's style from Jan 1 to the end of `rules.profile.windowEndMonth`
 * (or `asOf`, if earlier). The window closes before the statue is revealed, so the
 * statue chosen from it never changes afterwards.
 */
export function contributorProfile(
  history: ContributionHistory,
  year: number,
  asOf: IsoDate,
  rules: CarvingRules,
): ContributorProfile {
  const lastMonth = rules.profile.windowEndMonth;
  const windowEnd =
    lastMonth >= DECEMBER
      ? endOfYear(year)
      : addDays(formatIsoDate({ year, month: lastMonth + 1, day: 1 }), -1);
  const created = history.createdAt > startOfYear(year) ? history.createdAt : startOfYear(year);
  let days = 0;
  let activeDays = 0;
  let total = 0;
  let weekend = 0;
  forEachDay(created, minDate(windowEnd, asOf), (date) => {
    const count = history.days[date] ?? 0;
    days++;
    if (count === 0) return;
    activeDays++;
    total += count;
    const day = weekday(date);
    if (day === SATURDAY || day === SUNDAY) weekend += count;
  });
  const activeShare = days === 0 ? 0 : activeDays / days;
  const weekendShare = total === 0 ? 0 : weekend / total;
  return {
    style: styleFor(total, activeShare, weekendShare, rules),
    total,
    activeShare,
    weekendShare,
  };
}

function styleFor(
  total: number,
  activeShare: number,
  weekendShare: number,
  rules: CarvingRules,
): ContributorStyle {
  if (total < rules.profile.quietBelow) return 'quiet';
  if (weekendShare >= rules.profile.weekenderShare) return 'weekender';
  return activeShare >= rules.profile.steadyActiveShare ? 'steady' : 'sprinter';
}
