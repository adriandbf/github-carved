import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { FetchLike } from '@carved/core';
import { FIXTURES, fixtureFetch } from '@carved/fixtures';

import type { KvStore, PackBucket, RateLimiter, ResponseCache } from '../src/bindings';
import type { HandlerDependencies } from '../src/handler';
import { r2PackSource } from '../src/packs';

export const PACKS_DIR = join(import.meta.dirname, '..', '..', '..', 'packs');

export class MemoryKv implements KvStore {
  readonly values = new Map<string, string>();
  readonly puts: { key: string; ttl: number | undefined }[] = [];

  get(key: string): Promise<unknown> {
    const value = this.values.get(key);
    return Promise.resolve(value === undefined ? null : (JSON.parse(value) as unknown));
  }

  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void> {
    this.values.set(key, value);
    this.puts.push({ key, ttl: options?.expirationTtl });
    return Promise.resolve();
  }
}

/** An R2 stand-in backed by the packs directory on disk. */
export const diskBucket: PackBucket = {
  async get(key) {
    try {
      const bytes = await readFile(join(PACKS_DIR, key));
      return { arrayBuffer: () => Promise.resolve(new Uint8Array(bytes).buffer) };
    } catch {
      return null;
    }
  },
};

export class MemoryCache implements ResponseCache {
  readonly entries = new Map<string, Response>();

  match(key: string): Promise<Response | undefined> {
    return Promise.resolve(this.entries.get(key)?.clone());
  }

  async put(key: string, response: Response): Promise<void> {
    this.entries.set(key, response);
    await Promise.resolve();
  }
}

export const limiter = (success: boolean): RateLimiter & { calls: string[] } => {
  const calls: string[] = [];
  return {
    calls,
    limit: ({ key }) => {
      calls.push(key);
      return Promise.resolve({ success });
    },
  };
};

/** Answers GraphQL queries from the fixture whose login matches the query, counting calls. */
export function countingGitHub(): { fetch: FetchLike; calls: () => number } {
  let calls = 0;
  const fetch: FetchLike = (url, init) => {
    calls++;
    const { variables } = JSON.parse(init.body) as { variables: { login: string } };
    const fixture = Object.values(FIXTURES).find(
      (candidate) => candidate.login.toLowerCase() === variables.login.toLowerCase(),
    );
    if (!fixture) {
      return Promise.resolve(
        Response.json({
          data: { repositoryOwner: null, user: null },
          errors: [{ type: 'NOT_FOUND', message: 'not found' }],
        }),
      );
    }
    return fixtureFetch(fixture)(url, init);
  };
  return { fetch, calls: () => calls };
}

export interface TestDeps extends HandlerDependencies {
  readonly kv: MemoryKv;
  readonly cache: MemoryCache;
  readonly pending: Promise<unknown>[];
  readonly errors: unknown[];
}

export function testDeps(overrides: Partial<HandlerDependencies> = {}): TestDeps {
  const pending: Promise<unknown>[] = [];
  const errors: unknown[] = [];
  return {
    kv: new MemoryKv(),
    pack: r2PackSource(diskBucket, 'geo-placeholder'),
    cache: new MemoryCache(),
    limiter: null,
    getToken: () => Promise.resolve('test-token'),
    fetch: countingGitHub().fetch,
    now: () => new Date('2026-11-30T12:00:00Z'),
    waitUntil: (promise) => pending.push(promise),
    logError: (_message, error) => errors.push(error),
    pending,
    errors,
    ...overrides,
  } as TestDeps;
}
