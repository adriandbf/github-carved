import type { Env, ExecutionContext, ResponseCache } from './bindings';
import { installationTokenProvider } from './github-app';
import { handleRequest } from './handler';
import { assetsPackSource, r2PackSource, type PackSource } from './packs';
import { textResponse } from './responses';

const HTTP_INTERNAL_ERROR = 500;

// Isolate-wide state: pack files and the installation token outlive a single request.
const packSources = new Map<string, PackSource>();
let getToken: (() => Promise<string>) | null = null;

function packSource(env: Env): PackSource {
  let source = packSources.get(env.STYLE_PACK);
  if (!source) {
    if (env.PACKS) source = r2PackSource(env.PACKS, env.STYLE_PACK);
    else if (env.ASSETS) source = assetsPackSource(env.ASSETS, env.STYLE_PACK);
    else
      throw new Error('Bind either PACKS (R2) or ASSETS (static assets) to serve the style pack.');
    packSources.set(env.STYLE_PACK, source);
  }
  return source;
}

function edgeCache(): ResponseCache | null {
  const storage = (globalThis as { caches?: { default?: ResponseCache } }).caches;
  return storage?.default ?? null;
}

const fetchFromNetwork = (url: string, init: RequestInit) => fetch(url, init);

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    getToken ??= installationTokenProvider({
      appId: env.GITHUB_APP_ID,
      installationId: env.GITHUB_APP_INSTALLATION_ID,
      privateKeyPem: env.GITHUB_APP_PRIVATE_KEY,
      fetch: fetchFromNetwork,
      now: () => new Date(),
    });
    try {
      return await handleRequest(request, {
        kv: env.HISTORY,
        pack: packSource(env),
        cache: edgeCache(),
        limiter: env.MISS_LIMITER ?? null,
        getToken,
        fetch: fetchFromNetwork,
        now: () => new Date(),
        waitUntil: (promise) => ctx.waitUntil(promise),
        logError: (message, error) => console.error(message, error),
      });
    } catch (error) {
      console.error('Unhandled error', error);
      return textResponse('Internal error', HTTP_INTERNAL_ERROR, { 'cache-control': 'no-store' });
    }
  },
};
