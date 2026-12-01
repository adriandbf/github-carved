/**
 * Runs the bundled Worker in workerd (via Miniflare) with real KV, R2 and the
 * Cache API, warms it for a handful of users, then serves 1,000 requests and
 * fails if any of them reached GitHub.
 *
 * Usage: pnpm --filter @carved/endpoint load-test
 */
import { FIXTURES } from '@carved/fixtures';

import { startLocalWorker } from './local-worker';

const PACK = 'geo-placeholder';
const CACHED_REQUESTS = 1000;
const CONCURRENCY = 20;
const YEAR = 2026;
const THEMES = ['light', 'dark', 'auto'] as const;

function percentile(sorted: readonly number[], fraction: number): number {
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * fraction))] ?? 0;
}

const { miniflare, githubCalls, packFiles } = await startLocalWorker({ pack: PACK });

try {
  console.log(`Seeded ${packFiles} pack files into R2.`);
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
  const warmUpCalls = githubCalls();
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
  const newCalls = githubCalls() - warmUpCalls;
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
