import { describe, expect, it, vi } from 'vitest';

import { CarvedError, type ContributionHistory } from '@carved/core';

import {
  getHistory,
  historyCacheKey,
  TooManyRequestsError,
  type HistoryLookup,
} from '../src/history-cache';
import { MemoryKv } from './fakes';

const history: ContributionHistory = {
  login: 'adrian',
  createdAt: '2020-01-01',
  days: { '2026-01-02': 3 },
  years: {},
};
const refreshed: ContributionHistory = { ...history, days: { '2026-01-02': 4 } };
const NOW = new Date('2026-11-30T12:00:00Z');
const HOUR = 3_600_000;

function seed(kv: MemoryKv, fetchedAt: Date, year = 2026, value: unknown = history) {
  kv.values.set(
    historyCacheKey('adrian', year),
    JSON.stringify({ fetchedAt: fetchedAt.toISOString(), history: value }),
  );
}

const lookup = (overrides: Partial<HistoryLookup> = {}): HistoryLookup => ({
  login: 'Adrian',
  year: 2026,
  now: NOW,
  allowFetch: () => Promise.resolve(),
  fetchFromGitHub: vi.fn(() => Promise.resolve(refreshed)),
  logError: () => undefined,
  ...overrides,
});

describe('getHistory', () => {
  it('serves a fresh KV entry without calling GitHub', async () => {
    const kv = new MemoryKv();
    seed(kv, new Date(NOW.getTime() - 23 * HOUR));
    const input = lookup();
    expect(await getHistory(kv, input)).toEqual({ history, stale: false });
    expect(input.fetchFromGitHub).not.toHaveBeenCalled();
  });

  it('refreshes after a day and stores the result with a TTL', async () => {
    const kv = new MemoryKv();
    seed(kv, new Date(NOW.getTime() - 25 * HOUR));
    expect(await getHistory(kv, lookup())).toEqual({ history: refreshed, stale: false });
    expect(kv.puts).toEqual([{ key: 'history:v1:adrian:2026', ttl: 60 * 86_400 }]);
  });

  it('keeps past years fresh for a month', async () => {
    const kv = new MemoryKv();
    seed(kv, new Date(NOW.getTime() - 20 * 24 * HOUR), 2025);
    const input = lookup({ year: 2025 });
    await getHistory(kv, input);
    expect(input.fetchFromGitHub).not.toHaveBeenCalled();
  });

  it('fetches when nothing is cached', async () => {
    expect(await getHistory(new MemoryKv(), lookup())).toEqual({
      history: refreshed,
      stale: false,
    });
  });

  it('ignores a corrupt cache entry', async () => {
    const kv = new MemoryKv();
    seed(kv, NOW, 2026, { login: 42 });
    expect((await getHistory(kv, lookup())).history).toEqual(refreshed);
  });

  it('falls back to a stale copy when GitHub is rate limited', async () => {
    const kv = new MemoryKv();
    seed(kv, new Date(NOW.getTime() - 48 * HOUR));
    const failing = lookup({
      fetchFromGitHub: () => Promise.reject(new CarvedError('RATE_LIMITED', 'slow down')),
    });
    expect(await getHistory(kv, failing)).toEqual({ history, stale: true });
  });

  it('falls back to a stale copy when this client hit the miss limit', async () => {
    const kv = new MemoryKv();
    seed(kv, new Date(NOW.getTime() - 48 * HOUR));
    const input = lookup({ allowFetch: () => Promise.reject(new TooManyRequestsError('limited')) });
    expect(await getHistory(kv, input)).toEqual({ history, stale: true });
    expect(input.fetchFromGitHub).not.toHaveBeenCalled();
  });

  it('rethrows upstream failures when there is nothing cached', async () => {
    const failing = lookup({
      fetchFromGitHub: () => Promise.reject(new CarvedError('GITHUB_API', 'down')),
    });
    await expect(getHistory(new MemoryKv(), failing)).rejects.toThrow('down');
  });

  it('does not hide a user who no longer exists behind a stale copy', async () => {
    const kv = new MemoryKv();
    seed(kv, new Date(NOW.getTime() - 48 * HOUR));
    const gone = lookup({
      fetchFromGitHub: () => Promise.reject(new CarvedError('USER_NOT_FOUND', 'gone')),
    });
    await expect(getHistory(kv, gone)).rejects.toThrow('gone');
  });

  it('still returns a fresh fetch when the KV write fails (e.g. the daily write quota is used up)', async () => {
    const kv = new MemoryKv();
    kv.put = () => Promise.reject(new Error('KV put() limit exceeded for the day.'));
    const errors: unknown[] = [];
    const result = await getHistory(
      kv,
      lookup({ logError: (_message, error) => errors.push(error) }),
    );
    expect(result).toEqual({ history: refreshed, stale: false });
    expect(errors).toHaveLength(1);
  });

  it('treats a failing KV read as a cache miss', async () => {
    const kv = new MemoryKv();
    kv.get = () => Promise.reject(new Error('KV get() limit exceeded for the day.'));
    const errors: unknown[] = [];
    const input = lookup({ logError: (_message, error) => errors.push(error) });
    expect(await getHistory(kv, input)).toEqual({ history: refreshed, stale: false });
    expect(input.fetchFromGitHub).toHaveBeenCalledTimes(1);
    expect(errors).toHaveLength(1);
  });
});
