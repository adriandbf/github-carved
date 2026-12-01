/**
 * Runs the bundled Worker in workerd (via Miniflare) with real KV, R2 and the
 * Cache API, warms it for a handful of users, then serves 1,000 requests and
 * fails if any of them reached GitHub.
 *
 * Usage: pnpm --filter @carved/endpoint load-test
 */
import { build } from 'esbuild';
import { Miniflare } from 'miniflare';
import { generateKeyPairSync } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join, relative } from 'node:path';

import { FIXTURES, fixtureFetch } from '@carved/fixtures';

const COMPATIBILITY_DATE = '2026-07-01';
const PACK = 'geo-placeholder';
const PACK_DIR = join(import.meta.dirname, '..', '..', '..', 'packs', PACK);
const CACHED_REQUESTS = 1000;
const CONCURRENCY = 20;
const YEAR = 2026;
const THEMES = ['light', 'dark', 'auto'] as const;

let githubCalls = 0;

/** Stands in for api.github.com: installation tokens plus GraphQL answered from fixtures. */
async function fakeGitHub(request: Request): Promise<Response> {
  githubCalls++;
  const url = new URL(request.url);
  if (url.pathname.endsWith('/access_tokens')) {
    return Response.json({
      token: 'load-test-token',
      expires_at: new Date(Date.now() + 3_600_000).toISOString(),
    });
  }
  if (url.pathname === '/graphql') {
    const body = await request.text();
    const { variables } = JSON.parse(body) as { variables: { login: string } };
    const fixture = Object.values(FIXTURES).find(
      (candidate) => candidate.login === variables.login,
    );
    if (fixture) return fixtureFetch(fixture)(request.url, { method: 'POST', headers: {}, body });
  }
  return new Response('unexpected request in load test', { status: 500 });
}

async function bundleWorker(): Promise<string> {
  const result = await build({
    entryPoints: [join(import.meta.dirname, '..', 'src', 'index.ts')],
    bundle: true,
    format: 'esm',
    platform: 'neutral',
    conditions: ['workerd', 'worker', 'browser'],
    mainFields: ['module', 'main'],
    write: false,
  });
  const script = result.outputFiles[0]?.text;
  if (!script) throw new Error('esbuild produced no Worker bundle.');
  return script;
}

async function seedPack(miniflare: Miniflare): Promise<number> {
  // Miniflare's R2 types need @cloudflare/workers-types; only put() is used here.
  const bucket = (await miniflare.getR2Bucket('PACKS')) as unknown as {
    put(key: string, value: Uint8Array): Promise<unknown>;
  };
  const entries = await readdir(PACK_DIR, { recursive: true, withFileTypes: true });
  const files = entries
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name));
  for (const file of files) {
    await bucket.put(`${PACK}/${relative(PACK_DIR, file)}`, await readFile(file));
  }
  return files.length;
}

function percentile(sorted: readonly number[], fraction: number): number {
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * fraction))] ?? 0;
}

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const miniflare = new Miniflare({
  modules: true,
  script: await bundleWorker(),
  compatibilityDate: COMPATIBILITY_DATE,
  kvNamespaces: ['HISTORY'],
  r2Buckets: ['PACKS'],
  bindings: {
    STYLE_PACK: PACK,
    GITHUB_APP_ID: '12345',
    GITHUB_APP_INSTALLATION_ID: '678',
    GITHUB_APP_PRIVATE_KEY: privateKey.export({ type: 'pkcs1', format: 'pem' }).toString(),
  },
  outboundService: fakeGitHub,
});

try {
  console.log(`Seeded ${await seedPack(miniflare)} pack files into R2.`);
  const urls = Object.values(FIXTURES).flatMap((fixture) =>
    THEMES.map(
      (theme) => `http://carved.test/carved/${fixture.login}.svg?theme=${theme}&year=${YEAR}`,
    ),
  );

  for (const url of urls) {
    const response = await miniflare.dispatchFetch(url);
    if (response.status !== 200)
      throw new Error(`Warm-up ${url} returned ${response.status}: ${await response.text()}`);
    await response.arrayBuffer();
  }
  const warmUpCalls = githubCalls;
  console.log(
    `Warmed ${urls.length} images for ${Object.keys(FIXTURES).length} users with ${warmUpCalls} GitHub calls.`,
  );

  const latencies: number[] = [];
  const statuses = new Map<number, number>();
  let next = 0;
  async function worker(): Promise<void> {
    while (next < CACHED_REQUESTS) {
      const url = urls[next++ % urls.length]!;
      const started = performance.now();
      const response = await miniflare.dispatchFetch(url);
      await response.arrayBuffer();
      latencies.push(performance.now() - started);
      statuses.set(response.status, (statuses.get(response.status) ?? 0) + 1);
    }
  }
  const started = performance.now();
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  const elapsed = performance.now() - started;

  latencies.sort((a, b) => a - b);
  const newCalls = githubCalls - warmUpCalls;
  console.log(
    `Served ${latencies.length} requests in ${Math.round(elapsed)} ms ` +
      `(p50 ${percentile(latencies, 0.5).toFixed(1)} ms, p95 ${percentile(latencies, 0.95).toFixed(1)} ms). ` +
      `Statuses: ${JSON.stringify(Object.fromEntries(statuses))}. GitHub calls: ${newCalls}.`,
  );
  if (newCalls !== 0 || statuses.get(200) !== CACHED_REQUESTS) {
    console.error('Load test failed: cached requests must all succeed without calling GitHub.');
    process.exitCode = 1;
  } else {
    console.log('Load test passed.');
  }
} finally {
  await miniflare.dispose();
}
