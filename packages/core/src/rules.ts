import { CarvedError } from './errors';

export type FinishLevel = 'rough' | 'worked' | 'polished';

/**
 * Every tunable constant of the carving formula. Rules are versioned so a
 * past year can stay pinned to the rules it was carved with.
 */
export interface CarvingRules {
  readonly version: string;
  /** Per-day contribution cap, to blunt commit spam. */
  readonly dailyContributionCap: number;
  /** Minimum monthly baseline, so the yearly goal is never trivially small. */
  readonly monthlyGoalFloor: number;
  /** How many months before the year starts feed the baseline. */
  readonly baselineMonths: number;
  /** Accounts with fewer full months of history than this use the floor. */
  readonly minHistoryMonths: number;
  /** Year-end activity score at or above which each finish level applies. */
  readonly finishThresholds: { readonly worked: number; readonly polished: number };
  /** `auto` mode switches to Wrapped from this day of the year onwards. */
  readonly wrappedStart: { readonly month: number; readonly day: number };
  /** How a contributor's style is read from the start of the year (see profile.ts). */
  readonly profile: {
    /** Only contributions up to the end of this month count, so the style is settled before the statue is revealed. */
    readonly windowEndMonth: number;
    /** Fewer contributions than this in the window reads as "quiet". */
    readonly quietBelow: number;
    /** At least this share of contributions on Saturdays and Sundays reads as "weekender". */
    readonly weekenderShare: number;
    /** Contributing on at least this share of days reads as "steady"; fewer, as "sprinter". */
    readonly steadyActiveShare: number;
  };
  /** Days of recent activity that set how lively the chisel overlay is. */
  readonly effortWindowDays: number;
}

export const RULES_V1: CarvingRules = {
  version: 'v1',
  dailyContributionCap: 20,
  monthlyGoalFloor: 8,
  baselineMonths: 12,
  minHistoryMonths: 3,
  finishThresholds: { worked: 0.5, polished: 0.9 },
  wrappedStart: { month: 12, day: 15 },
  profile: { windowEndMonth: 3, quietBelow: 5, weekenderShare: 0.5, steadyActiveShare: 0.5 },
  effortWindowDays: 30,
};

const RULES_BY_VERSION: Readonly<Record<string, CarvingRules>> = {
  [RULES_V1.version]: RULES_V1,
};

export function getRules(version: string): CarvingRules {
  const rules = RULES_BY_VERSION[version];
  if (!rules) {
    const known = Object.keys(RULES_BY_VERSION).join(', ');
    throw new CarvedError('UNKNOWN_RULES', `Unknown rules version "${version}". Known: ${known}.`);
  }
  return rules;
}

/** Maps a year-end activity score (0–1) to the finish of the final frame. */
export function finishLevelFor(activityScore: number, rules: CarvingRules): FinishLevel {
  if (activityScore >= rules.finishThresholds.polished) return 'polished';
  if (activityScore >= rules.finishThresholds.worked) return 'worked';
  return 'rough';
}
