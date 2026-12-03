import { describe, expect, it } from 'vitest';

import { CarvedError, type FetchLike } from '@carved/core';

import { handleRequest } from '../src/handler';
import { historyCacheKey } from '../src/history-cache';
import { countingGitHub, limiter, testDeps } from './fakes';

const get = (path: string, headers: Record<string, string> = {}, method = 'GET') =>
  new Request(`https://carved.example${path}`, { method, headers });

const failingFetch =
  (code: 'RATE_LIMITED' | 'GITHUB_API'): FetchLike =>
  () =>
    Promise.reject(new CarvedError(code, 'GitHub is unavailable'));

describe('handleRequest', () => {
  it('serves a cacheable, self-contained SVG', async () => {
    const response = await handleRequest(get('/carved/adrian-heavy.svg?year=2026'), testDeps());
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('image/svg+xml; charset=utf-8');
    expect(response.headers.get('cache-control')).toBe(
      'public, s-maxage=86400, stale-while-revalidate=604800',
    );
    expect(response.headers.get('etag')).toMatch(/^"[0-9a-f]{32}"$/);
    const svg = await response.text();
    expect(svg).toMatch(/^<svg /);
    expect(svg).toContain('2026 · 91% carved');
  });

  it('serves repeat requests from the caches without calling GitHub', async () => {
    const github = countingGitHub();
    const deps = testDeps({ fetch: github.fetch });
    await handleRequest(get('/carved/adrian-heavy.svg'), deps);
    await Promise.all(deps.pending);
    const callsAfterFirst = github.calls();
    expect(callsAfterFirst).toBe(2);

    // Same image (different casing) comes from the response cache; other themes from KV.
    const again = await handleRequest(get('/carved/Adrian-Heavy.svg?theme=light'), deps);
    const dark = await handleRequest(get('/carved/adrian-heavy.svg?theme=dark'), deps);
    expect(again.status).toBe(200);
    expect(dark.status).toBe(200);
    expect(github.calls()).toBe(callsAfterFirst);
    expect(deps.cache.entries.size).toBe(2);
  });

  it('answers If-None-Match with 304, from the cache and when rendering', async () => {
    const deps = testDeps();
    const first = await handleRequest(get('/carved/adrian-sparse.svg'), deps);
    const etag = first.headers.get('etag')!;
    const fromRender = await handleRequest(
      get('/carved/adrian-sparse.svg', { 'if-none-match': etag }),
      deps,
    );
    await Promise.all(deps.pending);
    const fromCache = await handleRequest(
      get('/carved/adrian-sparse.svg', { 'if-none-match': etag }),
      deps,
    );
    for (const response of [fromRender, fromCache]) {
      expect(response.status).toBe(304);
      expect(response.headers.get('etag')).toBe(etag);
      expect(await response.text()).toBe('');
    }
  });

  it('answers HEAD with headers only', async () => {
    const response = await handleRequest(get('/carved/adrian-sparse.svg', {}, 'HEAD'), testDeps());
    expect(response.status).toBe(200);
    expect(response.headers.get('etag')).not.toBeNull();
    expect(await response.text()).toBe('');
  });

  it('switches themes with ?theme=auto', async () => {
    const svg = await (
      await handleRequest(get('/carved/adrian-sparse.svg?theme=auto'), testDeps())
    ).text();
    expect(svg).toContain('prefers-color-scheme:dark');
  });

  it.each([
    ['/carved/nobody-here.svg', 404, 'GitHub user not found'],
    ['/carved/bad_name.svg', 400, 'Not a valid GitHub username'],
    ['/carved/adrian.svg?theme=sepia', 400, 'Unknown theme &quot;sepia&quot;'],
  ])('serves a placeholder image for %s', async (path, status, message) => {
    const response = await handleRequest(get(path), testDeps());
    expect(response.status).toBe(status);
    expect(response.headers.get('content-type')).toBe('image/svg+xml; charset=utf-8');
    expect(response.headers.get('cache-control')).toBe('public, s-maxage=3600');
    expect(await response.text()).toContain(`>${message}</text>`);
  });

  it('rejects organizations with a placeholder', async () => {
    const orgFetch: FetchLike = () =>
      Promise.resolve(
        Response.json({ data: { repositoryOwner: { __typename: 'Organization' }, user: null } }),
      );
    const response = await handleRequest(
      get('/carved/adrian-org.svg'),
      testDeps({ fetch: orgFetch }),
    );
    expect(response.status).toBe(404);
    expect(await response.text()).toContain('Organizations are not supported');
  });

  it('serves the last known statue, briefly cached, when GitHub is rate limited', async () => {
    const deps = testDeps({ fetch: failingFetch('RATE_LIMITED') });
    const staleEntry = {
      fetchedAt: '2026-11-25T00:00:00.000Z',
      history: { login: 'adrian', createdAt: '2020-01-01', days: { '2026-11-02': 5 }, years: {} },
    };
    deps.kv.values.set(historyCacheKey('adrian', 2026), JSON.stringify(staleEntry));
    const response = await handleRequest(get('/carved/adrian.svg'), deps);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('public, s-maxage=300');
    expect(deps.pending).toHaveLength(0);
  });

  it('serves "block awaiting the chisel" for unknown users while GitHub is down', async () => {
    const deps = testDeps({ fetch: failingFetch('GITHUB_API') });
    const response = await handleRequest(get('/carved/adrian.svg'), deps);
    expect(response.status).toBe(503);
    expect(response.headers.get('retry-after')).toBe('60');
    expect(await response.text()).toContain('>Block awaiting the chisel</text>');
    expect(deps.errors).toHaveLength(1);
  });

  it('limits GitHub fetches per client IP', async () => {
    const blocked = limiter(false);
    const response = await handleRequest(
      get('/carved/adrian-heavy.svg', { 'cf-connecting-ip': '203.0.113.7' }),
      testDeps({ limiter: blocked }),
    );
    expect(response.status).toBe(429);
    expect(blocked.calls).toEqual(['203.0.113.7']);
  });

  it('does not consult the limiter for cache hits', async () => {
    const allowed = limiter(true);
    const deps = testDeps({ limiter: allowed });
    await handleRequest(get('/carved/adrian-heavy.svg'), deps);
    await handleRequest(get('/carved/adrian-heavy.svg?theme=dark'), deps);
    expect(allowed.calls).toHaveLength(1);
  });

  it('reports health', async () => {
    const response = await handleRequest(get('/health'), testDeps());
    expect(await response.json()).toEqual({ status: 'ok' });
  });

  it('rejects unknown routes and methods', async () => {
    expect((await handleRequest(get('/'), testDeps())).status).toBe(404);
    const post = await handleRequest(get('/carved/adrian.svg', {}, 'POST'), testDeps());
    expect(post.status).toBe(405);
    expect(post.headers.get('allow')).toBe('GET, HEAD');
  });

  it('serves the statue, not a 500, when KV is over its quota', async () => {
    const deps = testDeps();
    deps.kv.get = () => Promise.reject(new Error('KV get() limit exceeded for the day.'));
    deps.kv.put = () => Promise.reject(new Error('KV put() limit exceeded for the day.'));
    const response = await handleRequest(get('/carved/adrian-heavy.svg'), deps);
    expect(response.status).toBe(200);
    expect(await response.text()).toMatch(/^<svg /);
    expect(deps.errors).toHaveLength(2);
  });
});
