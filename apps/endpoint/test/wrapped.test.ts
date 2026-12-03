import { describe, expect, it } from 'vitest';

import type { FetchLike } from '@carved/core';

import { handleRequest } from '../src/handler';
import { countingGitHub, testDeps } from './fakes';

const get = (path: string, method = 'GET') =>
  new Request(`https://carved.example${path}`, { method });

describe('Wrapped on the hosted endpoint', () => {
  it('serves the Wrapped README SVG with ?mode=wrapped', async () => {
    const response = await handleRequest(get('/carved/adrian-heavy.svg?mode=wrapped'), testDeps());
    expect(response.status).toBe(200);
    const svg = await response.text();
    expect(svg).toContain('>CONTRIBUTIONS</text>');
    expect(svg.match(/<image/g)).toHaveLength(4);
  });

  it('switches to Wrapped automatically from December 15', async () => {
    const deps = testDeps({ now: () => new Date('2026-12-16T09:00:00Z') });
    const svg = await (await handleRequest(get('/carved/adrian-sparse.svg'), deps)).text();
    expect(svg).toContain('>TOP LANGUAGE</text>');
  });
});

describe('/wrapped/:username/:year', () => {
  it('serves the full reveal page with stats, every stage and share metadata', async () => {
    const response = await handleRequest(get('/wrapped/adrian-heavy/2026'), testDeps());
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(response.headers.get('content-security-policy')).toContain("default-src 'none'");
    expect(response.headers.get('cache-control')).toBe(
      'public, s-maxage=86400, stale-while-revalidate=604800',
    );
    const html = await response.text();
    expect(html).toContain('<h1>adrian-heavy&apos;s 2026, carved</h1>');
    expect(html.match(/<picture class="stage/g)).toHaveLength(36);
    expect(html).toContain(
      'srcset="https://carved.example/packs/geo-placeholder@1.1.0/families/blockform/shared/dark/0.png"',
    );
    expect(html).toMatch(
      /<meta property="og:image" content="https:\/\/carved\.example\/packs\/geo-placeholder@1\.1\.0\/statues\/[a-z]+-01\/light\/35-\w+\.png">/,
    );
    expect(html).toContain(
      'src=&quot;https://carved.example/carved/adrian-heavy.svg?year=2026&amp;mode=wrapped&quot;',
    );
    expect(html).toContain('CC0-1.0');
  });

  it('serves repeat views from the cache', async () => {
    const github = countingGitHub();
    const deps = testDeps({ fetch: github.fetch });
    await handleRequest(get('/wrapped/adrian-sparse/2026'), deps);
    await Promise.all(deps.pending);
    const calls = github.calls();
    expect((await handleRequest(get('/wrapped/adrian-sparse/2026'), deps)).status).toBe(200);
    expect(github.calls()).toBe(calls);
  });

  it.each([
    ['/wrapped/nobody-here/2026', 404, 'That GitHub user was not found.'],
    ['/wrapped/bad_name/2026', 400, 'Not a valid GitHub username'],
    ['/wrapped/adrian/2031', 400, 'Year must be 2008–2026'],
  ])('explains %s', async (path, status, message) => {
    const response = await handleRequest(get(path), testDeps());
    expect(response.status).toBe(status);
    expect(await response.text()).toContain(message);
  });

  it('reports GitHub outages without caching them for long', async () => {
    const down: FetchLike = () => Promise.resolve(new Response('', { status: 502 }));
    const response = await handleRequest(get('/wrapped/adrian/2026'), testDeps({ fetch: down }));
    expect(response.status).toBe(503);
    expect(response.headers.get('cache-control')).toBe('public, s-maxage=300');
  });
});

describe('/packs/<id>@<version>/<path>', () => {
  it('serves frames of the deployed pack as immutable', async () => {
    const response = await handleRequest(
      get('/packs/geo-placeholder@1.1.0/statues/sphere-01/light/35-polished.png'),
      testDeps(),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('image/png');
    expect(response.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
    expect(new Uint8Array(await response.arrayBuffer()).subarray(1, 4)).toEqual(
      Uint8Array.of(0x50, 0x4e, 0x47),
    );
  });

  it('serves the manifest as JSON', async () => {
    const response = await handleRequest(
      get('/packs/geo-placeholder@1.1.0/manifest.json'),
      testDeps(),
    );
    expect(response.headers.get('content-type')).toBe('application/json');
    expect(((await response.json()) as { id: string }).id).toBe('geo-placeholder');
  });

  it.each([
    '/packs/geo-placeholder@9.9.9/manifest.json',
    '/packs/photoreal-marble@1.0.0/manifest.json',
    '/packs/geo-placeholder@1.1.0/statues/missing.png',
  ])('returns 404 for %s', async (path) => {
    expect((await handleRequest(get(path), testDeps())).status).toBe(404);
  });
});

describe('choosing a statue', () => {
  it('carves the chosen statue on the image and the Wrapped page', async () => {
    const svg = await (
      await handleRequest(get('/carved/adrian-heavy.svg?mode=wrapped&statue=spire-01'), testDeps())
    ).text();
    expect(svg).toContain('The Spire');
    const page = await (
      await handleRequest(get('/wrapped/adrian-heavy/2026?statue=spire-01'), testDeps())
    ).text();
    expect(page).toContain('statues/spire-01/');
  });

  it('rejects a statue the pack does not have, before calling GitHub', async () => {
    const response = await handleRequest(
      get('/carved/adrian-heavy.svg?statue=zeus-09'),
      testDeps(),
    );
    expect(response.status).toBe(400);
    expect(await response.text()).toContain('Unknown statue &quot;zeus-09&quot;');
    expect(
      (await handleRequest(get('/wrapped/adrian-heavy/2026?statue=zeus-09'), testDeps())).status,
    ).toBe(400);
  });
});
