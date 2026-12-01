/**
 * Bundles the parity scenarios for Workers, runs them in workerd via
 * Miniflare, runs the same scenarios in Node, and fails if they differ.
 */
import { build } from 'esbuild';
import { Miniflare } from 'miniflare';
import { isDeepStrictEqual } from 'node:util';

import { runScenarios } from './scenarios';

const COMPATIBILITY_DATE = '2026-07-01';

async function runInWorkerd(): Promise<unknown> {
  const bundle = await build({
    entryPoints: [new URL('./worker.ts', import.meta.url).pathname],
    bundle: true,
    format: 'esm',
    platform: 'neutral',
    conditions: ['workerd', 'worker', 'browser'],
    mainFields: ['module', 'main'],
    write: false,
  });
  const script = bundle.outputFiles[0]?.text;
  if (!script) throw new Error('esbuild produced no output for the worker bundle.');

  const miniflare = new Miniflare({ modules: true, script, compatibilityDate: COMPATIBILITY_DATE });
  try {
    const response = await miniflare.dispatchFetch('http://parity.local/');
    if (!response.ok)
      throw new Error(`Worker failed (${response.status}): ${await response.text()}`);
    return await response.json();
  } finally {
    await miniflare.dispose();
  }
}

const [nodeResult, workerdResult] = await Promise.all([
  runScenarios().then((result) => JSON.parse(JSON.stringify(result)) as unknown),
  runInWorkerd(),
]);

if (!isDeepStrictEqual(nodeResult, workerdResult)) {
  console.error('Parity check failed: core produced different results on Node and workerd.');
  console.error('Node:', JSON.stringify(nodeResult).slice(0, 2000));
  console.error('workerd:', JSON.stringify(workerdResult).slice(0, 2000));
  process.exit(1);
}
console.log('Parity check passed: Node and workerd results are identical.');
