import { CarvedError, type ContributionHistory } from '@carved/core';
import { z } from 'zod';

import type { KvStore } from './bindings';

const MS_PER_HOUR = 3_600_000;
const SECONDS_PER_DAY = 86_400;
/** The current year's contributions change daily, so refresh them once a day. */
const CURRENT_YEAR_FRESH_MS = 24 * MS_PER_HOUR;
/** Past years barely change; refresh them monthly. */
const PAST_YEAR_FRESH_MS = 30 * 24 * MS_PER_HOUR;
/** Keep entries long after they go stale, as a fallback while GitHub is unavailable. */
const KV_TTL_SECONDS = 60 * SECONDS_PER_DAY;
/** Upstream failures that a stale copy can paper over. */
const RECOVERABLE_CODES = new Set(['RATE_LIMITED', 'GITHUB_API', 'BAD_RESPONSE', 'UNAUTHORIZED']);

const count = z.number().int().nonnegative();
const cachedHistorySchema = z.object({
  fetchedAt: z.iso.datetime(),
  history: z.object({
    login: z.string(),
    createdAt: z.string(),
    days: z.record(z.string(), count),
    years: z.record(
      z.string(),
      z.object({
        year: z.number().int(),
        totals: z.object({
          commits: count,
          pullRequests: count,
          reviews: count,
          issues: count,
          restricted: count,
        }),
        repositories: z.array(
          z.object({ name: z.string(), primaryLanguage: z.string().nullable(), commits: count }),
        ),
      }),
    ),
  }),
});

/** Our own per-IP limit on GitHub fetches was hit. */
export class TooManyRequestsError extends Error {
  override readonly name = 'TooManyRequestsError';
}

export interface HistoryLookup {
  readonly login: string;
  readonly year: number;
  readonly now: Date;
  /** Throws TooManyRequestsError if this client may not trigger a GitHub fetch right now. */
  readonly allowFetch: () => Promise<void>;
  readonly fetchFromGitHub: () => Promise<ContributionHistory>;
}

export interface HistoryResult {
  readonly history: ContributionHistory;
  /** True when GitHub couldn't be reached and an out-of-date copy was used. */
  readonly stale: boolean;
}

export function historyCacheKey(login: string, year: number): string {
  return `history:v1:${login.toLowerCase()}:${year}`;
}

/**
 * Returns the user's contribution history from KV when fresh, otherwise
 * from GitHub, falling back to a stale copy if GitHub fails.
 */
export async function getHistory(kv: KvStore, lookup: HistoryLookup): Promise<HistoryResult> {
  const key = historyCacheKey(lookup.login, lookup.year);
  const parsed = cachedHistorySchema.safeParse(await kv.get(key, 'json'));
  const cached = parsed.success ? parsed.data : null;
  const freshFor =
    lookup.year < lookup.now.getUTCFullYear() ? PAST_YEAR_FRESH_MS : CURRENT_YEAR_FRESH_MS;
  if (cached && lookup.now.getTime() - Date.parse(cached.fetchedAt) < freshFor) {
    return { history: cached.history, stale: false };
  }

  try {
    await lookup.allowFetch();
    const history = await lookup.fetchFromGitHub();
    await kv.put(key, JSON.stringify({ fetchedAt: lookup.now.toISOString(), history }), {
      expirationTtl: KV_TTL_SECONDS,
    });
    return { history, stale: false };
  } catch (error) {
    const recoverable =
      error instanceof TooManyRequestsError ||
      (error instanceof CarvedError && RECOVERABLE_CODES.has(error.code));
    if (cached && recoverable) return { history: cached.history, stale: true };
    throw error;
  }
}
