/**
 * The subset of the Workers runtime bindings the endpoint uses, typed
 * structurally so tests can pass in-memory fakes.
 */

export interface KvStore {
  get(key: string, type: 'json'): Promise<unknown>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
}

/** The Worker's static assets binding. */
export interface AssetsFetcher {
  fetch(request: Request): Promise<Response>;
}

export interface PackBucket {
  get(key: string): Promise<{ arrayBuffer(): Promise<ArrayBuffer> } | null>;
}

/** Cloudflare's Rate Limiting binding. */
export interface RateLimiter {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

export interface ResponseCache {
  match(key: string): Promise<Response | undefined>;
  put(key: string, response: Response): Promise<void>;
}

export interface Env {
  readonly HISTORY: KvStore;
  /** Pack files in R2. When unbound, they are read from the static assets instead. */
  readonly PACKS?: PackBucket;
  /** Static assets: the demo site, plus pack files under /_packs/<pack id>/. */
  readonly ASSETS?: AssetsFetcher;
  /** Limits GitHub fetches (cache misses) per client IP. Optional in local dev. */
  readonly MISS_LIMITER?: RateLimiter;
  readonly STYLE_PACK: string;
  readonly GITHUB_APP_ID: string;
  readonly GITHUB_APP_INSTALLATION_ID: string;
  /** PEM private key of the GitHub App, set with `wrangler secret put`. */
  readonly GITHUB_APP_PRIVATE_KEY: string;
}

export interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
}
