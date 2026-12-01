import { describe, expect, it } from 'vitest';

import {
  conditional,
  etagFor,
  matchesIfNoneMatch,
  svgResponse,
  withoutBodyForHead,
} from '../src/responses';

describe('etagFor', () => {
  it('is a stable quoted hash', async () => {
    const etag = await etagFor('plan');
    expect(etag).toMatch(/^"[0-9a-f]{32}"$/);
    expect(await etagFor('plan')).toBe(etag);
    expect(await etagFor('other plan')).not.toBe(etag);
  });
});

describe('matchesIfNoneMatch', () => {
  it.each([
    ['"abc"', '"abc"', true],
    ['W/"abc"', '"abc"', true],
    ['"x", "abc"', '"abc"', true],
    ['*', '"abc"', true],
    ['"x"', '"abc"', false],
    [null, '"abc"', false],
  ])('%s vs %s → %s', (header, etag, expected) => {
    expect(matchesIfNoneMatch(header, etag)).toBe(expected);
  });
});

describe('conditional', () => {
  const response = svgResponse('<svg/>', { cacheControl: 'public', etag: '"abc"' });

  it('returns 304 without a body when the client has the response', async () => {
    const result = conditional(
      new Request('https://x/', { headers: { 'if-none-match': '"abc"' } }),
      response,
    );
    expect(result.status).toBe(304);
    expect(result.headers.get('etag')).toBe('"abc"');
    expect(await result.text()).toBe('');
  });

  it('returns the response otherwise', () => {
    expect(conditional(new Request('https://x/'), response)).toBe(response);
  });
});

describe('svgResponse', () => {
  it('sets SVG security and cache headers', () => {
    const headers = svgResponse('<svg/>', { cacheControl: 'public, s-maxage=1' }).headers;
    expect(headers.get('content-type')).toBe('image/svg+xml; charset=utf-8');
    expect(headers.get('x-content-type-options')).toBe('nosniff');
    expect(headers.get('content-security-policy')).toContain("default-src 'none'");
    expect(headers.get('cache-control')).toBe('public, s-maxage=1');
  });
});

describe('withoutBodyForHead', () => {
  it('drops the body for HEAD but keeps headers', async () => {
    const response = svgResponse('<svg/>', { cacheControl: 'public', etag: '"a"' });
    const head = withoutBodyForHead(new Request('https://x/', { method: 'HEAD' }), response);
    expect(head.headers.get('etag')).toBe('"a"');
    expect(await head.text()).toBe('');
  });
});
