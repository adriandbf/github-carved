/**
 * The subset of the Workers runtime bindings the endpoint uses, typed
 * structurally so tests can pass in-memory fakes.
 */

export interface KvStore {
  get(key: string, type: 'json'): Promise<unknown>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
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
  readonly PACKS: PackBucket;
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
