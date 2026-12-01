import { z } from 'zod';

import { endOfYear, parseIsoDate, startOfYear, type IsoDate } from './dates';
import { CarvedError } from './errors';
import type { ContributionHistory, RepositoryContribution, YearSummary } from './types';

export const GITHUB_GRAPHQL_URL = 'https://api.github.com/graphql';

/** Commit contributions are reported for at most this many repositories. */
const MAX_REPOSITORIES = 100;
const LOGIN_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/;
const HTTP_UNAUTHORIZED = 401;
const HTTP_FORBIDDEN = 403;
const HTTP_TOO_MANY_REQUESTS = 429;
const MS_PER_SECOND = 1000;

/** The subset of `fetch` that core needs, so callers can inject any implementation. */
export type FetchLike = (
  url: string,
  init: { method: 'POST'; headers: Record<string, string>; body: string },
) => Promise<Response>;

export interface FetchHistoryOptions {
  readonly login: string;
  /** The year being carved. The previous year is fetched too, for the baseline. */
  readonly year: number;
  readonly token: string;
  readonly fetch: FetchLike;
}

export const CONTRIBUTIONS_QUERY = `
query Carved($login: String!, $from: DateTime!, $to: DateTime!) {
  repositoryOwner(login: $login) { __typename }
  user(login: $login) {
    login
    createdAt
    contributionsCollection(from: $from, to: $to) {
      totalCommitContributions
      totalPullRequestContributions
      totalPullRequestReviewContributions
      totalIssueContributions
      restrictedContributionsCount
      contributionCalendar { weeks { contributionDays { date contributionCount } } }
      commitContributionsByRepository(maxRepositories: ${MAX_REPOSITORIES}) {
        repository { nameWithOwner primaryLanguage { name } }
        contributions { totalCount }
      }
    }
  }
}`;

const count = z.number().int().nonnegative();

const collectionSchema = z.object({
  totalCommitContributions: count,
  totalPullRequestContributions: count,
  totalPullRequestReviewContributions: count,
  totalIssueContributions: count,
  restrictedContributionsCount: count,
  contributionCalendar: z.object({
    weeks: z.array(
      z.object({
        contributionDays: z.array(z.object({ date: z.string(), contributionCount: count })),
      }),
    ),
  }),
  commitContributionsByRepository: z.array(
    z.object({
      repository: z.object({
        nameWithOwner: z.string(),
        primaryLanguage: z.object({ name: z.string() }).nullable(),
      }),
      contributions: z.object({ totalCount: count }),
    }),
  ),
});

const responseSchema = z.object({
  data: z
    .object({
      repositoryOwner: z.object({ __typename: z.string() }).nullable(),
      user: z
        .object({
          login: z.string(),
          createdAt: z.string(),
          contributionsCollection: collectionSchema,
        })
        .nullable(),
    })
    .nullable()
    .optional(),
  errors: z.array(z.object({ type: z.string().optional(), message: z.string() })).optional(),
});

type YearResponse = z.infer<typeof responseSchema>;
type FetchedUser = NonNullable<NonNullable<YearResponse['data']>['user']>;

/**
 * Fetches everything core needs for `year` and normalizes it. GitHub limits a
 * contributions query to one year, so this makes one request per year.
 */
export async function fetchContributionHistory(
  options: FetchHistoryOptions,
): Promise<ContributionHistory> {
  validateLogin(options.login);
  const current = await fetchYear(options, options.year);
  const entries = [{ year: options.year, user: current }];
  const createdYear = parseIsoDate(toCalendarDate(current.createdAt)).year;
  if (createdYear < options.year) {
    const previousYear = options.year - 1;
    entries.unshift({ year: previousYear, user: await fetchYear(options, previousYear) });
  }
  return buildHistory(entries);
}

/** Builds a history from validated per-year responses. The last entry's login wins. */
export function buildHistory(
  entries: readonly { year: number; user: FetchedUser }[],
): ContributionHistory {
  const latest = entries.at(-1);
  if (!latest) {
    throw new CarvedError('INVALID_INPUT', 'At least one year of contributions is required.');
  }
  const days: Record<IsoDate, number> = {};
  const years: Record<string, YearSummary> = {};
  for (const { year, user } of entries) {
    const collection = user.contributionsCollection;
    for (const week of collection.contributionCalendar.weeks) {
      for (const { date, contributionCount } of week.contributionDays) {
        if (contributionCount > 0 && parseIsoDate(date).year === year) {
          days[date] = contributionCount;
        }
      }
    }
    years[String(year)] = {
      year,
      totals: {
        commits: collection.totalCommitContributions,
        pullRequests: collection.totalPullRequestContributions,
        reviews: collection.totalPullRequestReviewContributions,
        issues: collection.totalIssueContributions,
        restricted: collection.restrictedContributionsCount,
      },
      repositories: collection.commitContributionsByRepository.map(
        (entry): RepositoryContribution => ({
          name: entry.repository.nameWithOwner,
          primaryLanguage: entry.repository.primaryLanguage?.name ?? null,
          commits: entry.contributions.totalCount,
        }),
      ),
    };
  }
  return {
    login: latest.user.login,
    createdAt: toCalendarDate(latest.user.createdAt),
    days: sortKeys(days),
    years,
  };
}

/** Parses a raw GraphQL response body, raising a CarvedError for every known failure. */
export function parseYearResponse(login: string, body: unknown): FetchedUser {
  const parsed = responseSchema.safeParse(body);
  if (!parsed.success) {
    throw new CarvedError('BAD_RESPONSE', 'GitHub returned an unexpected response shape.', {
      cause: parsed.error,
    });
  }
  const { data, errors = [] } = parsed.data;
  if (errors.some((error) => error.type === 'RATE_LIMITED')) {
    throw rateLimitError(null);
  }
  if (data?.repositoryOwner?.__typename === 'Organization') {
    throw new CarvedError(
      'ORGANIZATION',
      `"${login}" is an organization. GitHub Carved works with personal accounts only.`,
    );
  }
  if (data && !data.repositoryOwner) {
    throw new CarvedError('USER_NOT_FOUND', `GitHub user "${login}" was not found.`);
  }
  if (!data?.user) {
    const detail = errors.map((error) => error.message).join('; ') || 'no user data returned';
    throw new CarvedError('GITHUB_API', `GitHub API error for "${login}": ${detail}`);
  }
  return data.user;
}

async function fetchYear(options: FetchHistoryOptions, year: number): Promise<FetchedUser> {
  const response = await options.fetch(GITHUB_GRAPHQL_URL, {
    method: 'POST',
    headers: {
      authorization: `bearer ${options.token}`,
      'content-type': 'application/json',
      'user-agent': 'github-carved',
    },
    body: JSON.stringify({
      query: CONTRIBUTIONS_QUERY,
      variables: {
        login: options.login,
        from: `${startOfYear(year)}T00:00:00Z`,
        to: `${endOfYear(year)}T23:59:59Z`,
      },
    }),
  });
  if (!response.ok) {
    throw httpError(response);
  }
  return parseYearResponse(options.login, await response.json());
}

function httpError(response: Response): CarvedError {
  const remaining = response.headers.get('x-ratelimit-remaining');
  const isRateLimited =
    response.status === HTTP_TOO_MANY_REQUESTS ||
    (response.status === HTTP_FORBIDDEN &&
      (remaining === '0' || response.headers.has('retry-after')));
  if (isRateLimited) {
    return rateLimitError(response.headers.get('x-ratelimit-reset'));
  }
  if (response.status === HTTP_UNAUTHORIZED) {
    return new CarvedError(
      'UNAUTHORIZED',
      'GitHub rejected the token (401). Check that github_token is valid and not expired.',
    );
  }
  return new CarvedError('GITHUB_API', `GitHub API request failed with HTTP ${response.status}.`);
}

function rateLimitError(resetEpochSeconds: string | null): CarvedError {
  const resetAt = Number(resetEpochSeconds);
  const when =
    resetEpochSeconds && Number.isFinite(resetAt)
      ? ` It resets at ${new Date(resetAt * MS_PER_SECOND).toISOString()}.`
      : '';
  return new CarvedError('RATE_LIMITED', `GitHub API rate limit reached.${when} Try again later.`);
}

/** Whether `login` is a syntactically valid GitHub username. */
export function isValidLogin(login: string): boolean {
  return LOGIN_PATTERN.test(login);
}

function validateLogin(login: string): void {
  if (!isValidLogin(login)) {
    throw new CarvedError('INVALID_INPUT', `"${login}" is not a valid GitHub username.`);
  }
}

/** GitHub returns `createdAt` as a UTC timestamp; keep only its calendar day. */
function toCalendarDate(dateTime: string): IsoDate {
  const date = dateTime.slice(0, 10);
  parseIsoDate(date);
  return date;
}

function sortKeys<T>(record: Record<string, T>): Record<string, T> {
  return Object.fromEntries(Object.entries(record).sort(([a], [b]) => (a < b ? -1 : 1)));
}
