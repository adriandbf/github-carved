import { describe, expect, it, vi } from 'vitest';

import {
  CarvedError,
  fetchContributionHistory,
  GITHUB_GRAPHQL_URL,
  isValidLogin,
  type FetchLike,
} from '../src';
import { FIXTURES, fixtureFetch } from '@carved/fixtures';

const fetchFrom = (responder: () => Response): FetchLike =>
  vi.fn(() => Promise.resolve(responder()));

const load = (fetch: FetchLike, login = 'adrian', year = 2026) =>
  fetchContributionHistory({ login, year, token: 'test-token', fetch });

async function expectCarvedError(promise: Promise<unknown>, code: string, message: RegExp) {
  const error: unknown = await promise.catch((caught: unknown) => caught);
  expect(error).toBeInstanceOf(CarvedError);
  expect((error as CarvedError).code).toBe(code);
  expect((error as CarvedError).message).toMatch(message);
}

describe('fetchContributionHistory', () => {
  it('normalizes a fixture into a ContributionHistory', async () => {
    const history = await load(fixtureFetch(FIXTURES.heavy), 'adrian-heavy');
    expect(history.login).toBe('adrian-heavy');
    expect(history.createdAt).toBe('2016-03-14');
    expect(Object.keys(history.years)).toEqual(['2025', '2026']);
    expect(Object.values(history.days).every((count) => count > 0)).toBe(true);
    expect(Object.keys(history.days)).toEqual([...Object.keys(history.days)].sort());
    expect(history.years['2026']?.repositories[0]).toEqual({
      name: 'adrian-heavy/compiler',
      primaryLanguage: 'Rust',
      commits: expect.any(Number) as number,
    });
  });

  it('fetches one query per year and skips years before the account existed', async () => {
    const heavyFetch = vi.fn(fixtureFetch(FIXTURES.heavy));
    await load(heavyFetch, 'adrian-heavy');
    expect(heavyFetch).toHaveBeenCalledTimes(2);

    const newFetch = vi.fn(fixtureFetch(FIXTURES.new));
    const history = await load(newFetch, 'adrian-new');
    expect(newFetch).toHaveBeenCalledTimes(1);
    expect(Object.keys(history.years)).toEqual(['2026']);
  });

  it('queries a whole calendar year with the token', async () => {
    const fetch = vi.fn(fixtureFetch(FIXTURES.new));
    await load(fetch, 'adrian-new');
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe(GITHUB_GRAPHQL_URL);
    expect(init.headers.authorization).toBe('bearer test-token');
    expect((JSON.parse(init.body) as { variables: unknown }).variables).toEqual({
      login: 'adrian-new',
      from: '2026-01-01T00:00:00Z',
      to: '2026-12-31T23:59:59Z',
    });
  });

  it('returns the canonical login for renamed or differently-cased users', async () => {
    const history = await load(fixtureFetch(FIXTURES.zero), 'Adrian-ZERO');
    expect(history.login).toBe('adrian-zero');
  });

  it('keeps an all-zero calendar as an empty day map', async () => {
    const history = await load(fixtureFetch(FIXTURES.zero), 'adrian-zero');
    expect(history.days).toEqual({});
    expect(history.years['2026']?.totals.commits).toBe(0);
  });

  it('drops calendar days that fall outside the queried year', async () => {
    const response = structuredClone(FIXTURES.new.responses['2026']);
    response.data.user.contributionsCollection.contributionCalendar.weeks[0]!.contributionDays.unshift(
      {
        date: '2025-12-31',
        contributionCount: 4,
      },
    );
    const history = await load(
      fetchFrom(() => Response.json(response)),
      'adrian-new',
    );
    expect(history.days['2025-12-31']).toBeUndefined();
  });

  it('rejects organizations with a clear error', async () => {
    const body = {
      data: { repositoryOwner: { __typename: 'Organization' }, user: null },
      errors: [
        {
          type: 'NOT_FOUND',
          message: "Could not resolve to a User with the login of 'adrian-org'.",
        },
      ],
    };
    await expectCarvedError(
      load(
        fetchFrom(() => Response.json(body)),
        'adrian-org',
      ),
      'ORGANIZATION',
      /organization/,
    );
  });

  it('reports unknown users', async () => {
    const body = {
      data: { repositoryOwner: null, user: null },
      errors: [{ type: 'NOT_FOUND', message: 'Could not resolve to a User' }],
    };
    await expectCarvedError(
      load(fetchFrom(() => Response.json(body))),
      'USER_NOT_FOUND',
      /"adrian" was not found/,
    );
  });

  it('reports HTTP rate limits with the reset time', async () => {
    const fetch = fetchFrom(
      () =>
        new Response('', {
          status: 403,
          headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1796083200' },
        }),
    );
    await expectCarvedError(load(fetch), 'RATE_LIMITED', /resets at 2026-12-01T00:00:00.000Z/);
  });

  it('reports secondary rate limits (429)', async () => {
    await expectCarvedError(
      load(fetchFrom(() => new Response('', { status: 429 }))),
      'RATE_LIMITED',
      /rate limit/,
    );
  });

  it('reports GraphQL rate limits', async () => {
    const body = {
      data: null,
      errors: [{ type: 'RATE_LIMITED', message: 'API rate limit exceeded' }],
    };
    await expectCarvedError(
      load(fetchFrom(() => Response.json(body))),
      'RATE_LIMITED',
      /rate limit/,
    );
  });

  it('reports a rejected token', async () => {
    await expectCarvedError(
      load(fetchFrom(() => new Response('', { status: 401 }))),
      'UNAUTHORIZED',
      /github_token/,
    );
  });

  it('reports other HTTP failures', async () => {
    await expectCarvedError(
      load(fetchFrom(() => new Response('', { status: 502 }))),
      'GITHUB_API',
      /HTTP 502/,
    );
  });

  it('reports other GraphQL errors', async () => {
    const body = { data: null, errors: [{ message: 'Something went wrong' }] };
    await expectCarvedError(
      load(fetchFrom(() => Response.json(body))),
      'GITHUB_API',
      /Something went wrong/,
    );
  });

  it('rejects malformed responses', async () => {
    const body = { data: { repositoryOwner: { __typename: 'User' }, user: { login: 'adrian' } } };
    await expectCarvedError(
      load(fetchFrom(() => Response.json(body))),
      'BAD_RESPONSE',
      /unexpected response/,
    );
  });

  it.each(['', '-adrian', 'adrian--x', 'a'.repeat(40), 'adrian/../x'])(
    'rejects invalid login %j without calling GitHub',
    async (login) => {
      const fetch = vi.fn<FetchLike>();
      await expectCarvedError(load(fetch, login), 'INVALID_INPUT', /not a valid GitHub username/);
      expect(fetch).not.toHaveBeenCalled();
    },
  );
});

describe('isValidLogin', () => {
  it.each(['adrian', 'Adrian-DB', 'a', 'a1-b2', 'x'.repeat(39)])('accepts %j', (login) => {
    expect(isValidLogin(login)).toBe(true);
  });

  it.each(['', '-adrian', 'adrian-', 'a--b', 'x'.repeat(40), 'a_b', 'a.b'])(
    'rejects %j',
    (login) => {
      expect(isValidLogin(login)).toBe(false);
    },
  );
});
