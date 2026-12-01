/**
 * Runs the bundled Worker in workerd via Miniflare with real KV, R2 and the Cache API,
 * a seeded style pack, and api.github.com replaced by the test fixtures.
 */
import { build } from 'esbuild';
import { Miniflare } from 'miniflare';
import { generateKeyPairSync } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join, relative } from 'node:path';

import { FIXTURES, fixtureFetch } from '@carved/fixtures';

const COMPATIBILITY_DATE = '2026-07-01';
const PACKS_DIR = join(import.meta.dirname, '..', '..', '..', 'packs');

export interface LocalWorker {
  readonly miniflare: Miniflare;
  /** Requests the Worker made to GitHub so far (tokens and GraphQL). */
  readonly githubCalls: () => number;
  readonly packFiles: number;
}

/** Stands in for api.github.com: installation tokens plus GraphQL answered from fixtures. */
function fakeGitHub(onCall: () => void) {
  return async (request: Request): Promise<Response> => {
    onCall();
    const url = new URL(request.url);
    if (url.pathname.endsWith('/access_tokens')) {
      return Response.json({
        token: 'local-token',
        expires_at: new Date(Date.now() + 3_600_000).toISOString(),
      });
    }
    if (url.pathname === '/graphql') {
      const body = await request.text();
      const { variables } = JSON.parse(body) as { variables: { login: string } };
      const fixture = Object.values(FIXTURES).find(
        (candidate) => candidate.login.toLowerCase() === variables.login.toLowerCase(),
      );
      if (fixture) return fixtureFetch(fixture)(request.url, { method: 'POST', headers: {}, body });
      return Response.json({
        data: { repositoryOwner: null, user: null },
        errors: [{ type: 'NOT_FOUND', message: 'Could not resolve to a User' }],
      });
    }
    return new Response('unexpected request to GitHub', { status: 500 });
  };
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

async function seedPack(miniflare: Miniflare, pack: string): Promise<number> {
  // Miniflare's R2 types need @cloudflare/workers-types; only put() is used here.
  const bucket = (await miniflare.getR2Bucket('PACKS')) as unknown as {
    put(key: string, value: Uint8Array): Promise<unknown>;
  };
  const packDir = join(PACKS_DIR, pack);
  const entries = await readdir(packDir, { recursive: true, withFileTypes: true });
  const files = entries
    .filter((entry) => entry.isFile() && !entry.name.endsWith('.jpg'))
    .map((entry) => join(entry.parentPath, entry.name));
  for (const file of files) {
    await bucket.put(`${pack}/${relative(packDir, file)}`, await readFile(file));
  }
  return files.length;
}

export async function startLocalWorker(options: {
  pack: string;
  port?: number;
}): Promise<LocalWorker> {
  let calls = 0;
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const miniflare = new Miniflare({
    modules: true,
    script: await bundleWorker(),
    compatibilityDate: COMPATIBILITY_DATE,
    kvNamespaces: ['HISTORY'],
    r2Buckets: ['PACKS'],
    bindings: {
      STYLE_PACK: options.pack,
      GITHUB_APP_ID: '12345',
      GITHUB_APP_INSTALLATION_ID: '678',
      GITHUB_APP_PRIVATE_KEY: privateKey.export({ type: 'pkcs1', format: 'pem' }).toString(),
    },
    outboundService: fakeGitHub(() => calls++),
    ...(options.port === undefined ? {} : { port: options.port }),
  });
  const packFiles = await seedPack(miniflare, options.pack);
  return { miniflare, githubCalls: () => calls, packFiles };
}
