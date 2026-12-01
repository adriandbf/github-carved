import { CarvedError, fetchContributionHistory, RULES_V1, type FetchLike } from '@carved/core';
import {
  planCarving,
  planFingerprint,
  planPlaceholder,
  renderPlan,
  type ThemeOption,
} from '@carved/render';

import type { KvStore, RateLimiter, ResponseCache } from './bindings';
import { getHistory, TooManyRequestsError } from './history-cache';
import type { PackSource } from './packs';
import {
  InvalidRequestError,
  matchCarvedRoute,
  parseCarvedParams,
  responseCacheKey,
  type CarvedParams,
} from './params';
import {
  CACHE_DEGRADED,
  CACHE_ERROR,
  CACHE_FRESH,
  conditional,
  etagFor,
  jsonResponse,
  svgResponse,
  textResponse,
  withoutBodyForHead,
} from './responses';

export interface HandlerDependencies {
  readonly kv: KvStore;
  readonly pack: PackSource;
  /** The edge cache; null where none is available. */
  readonly cache: ResponseCache | null;
  readonly limiter: RateLimiter | null;
  readonly getToken: () => Promise<string>;
  readonly fetch: FetchLike;
  readonly now: () => Date;
  readonly waitUntil: (promise: Promise<unknown>) => void;
  readonly logError: (message: string, error: unknown) => void;
}

const AWAITING_CHISEL = 'Block awaiting the chisel';
const RETRY_AFTER_SECONDS = '60';
const HTTP = {
  badRequest: 400,
  notFound: 404,
  methodNotAllowed: 405,
  tooManyRequests: 429,
  serviceUnavailable: 503,
} as const;

/** Routes a request: `/health`, or `/carved/:username.svg`. */
export async function handleRequest(
  request: Request,
  deps: HandlerDependencies,
): Promise<Response> {
  const url = new URL(request.url);
  if (url.pathname === '/health') return jsonResponse({ status: 'ok' });
  const username = matchCarvedRoute(url.pathname);
  if (username === null)
    return textResponse('Not found. Use /carved/<username>.svg', HTTP.notFound);
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return textResponse('Method not allowed', HTTP.methodNotAllowed, { allow: 'GET, HEAD' });
  }
  return withoutBodyForHead(request, await serveStatue(request, url, username, deps));
}

async function serveStatue(
  request: Request,
  url: URL,
  username: string,
  deps: HandlerDependencies,
): Promise<Response> {
  const now = deps.now();
  const manifest = await deps.pack.manifest();
  const themeHint = url.searchParams.get('theme') === 'dark' ? 'dark' : 'light';

  let params: CarvedParams;
  try {
    params = parseCarvedParams(username, url.searchParams, now.getUTCFullYear());
  } catch (error) {
    if (!(error instanceof InvalidRequestError)) throw error;
    return placeholder(deps, themeHint, error.message, HTTP.badRequest, CACHE_ERROR);
  }

  const pack = `${manifest.id}@${manifest.version}`;
  const cacheKey = responseCacheKey(params, pack);
  const cached = await deps.cache?.match(cacheKey);
  if (cached) return conditional(request, cached);

  let result;
  try {
    result = await getHistory(deps.kv, {
      login: params.login,
      year: params.year,
      now,
      allowFetch: () => allowFetch(request, deps.limiter),
      fetchFromGitHub: async () =>
        fetchContributionHistory({
          login: params.login,
          year: params.year,
          token: await deps.getToken(),
          fetch: deps.fetch,
        }),
    });
  } catch (error) {
    return errorResponse(error, params.theme, deps);
  }

  const { plan } = await planCarving({
    history: result.history,
    year: params.year,
    asOf: now.toISOString().slice(0, 10),
    mode: params.mode,
    theme: params.theme,
    caption: params.caption,
    manifest,
    rules: RULES_V1,
  });
  const etag = await etagFor(planFingerprint(plan));
  const cacheControl = result.stale ? CACHE_DEGRADED : CACHE_FRESH;
  const notModified = conditional(
    request,
    new Response(null, { headers: { etag, 'cache-control': cacheControl } }),
  );
  if (notModified.status !== 200) return notModified;

  const response = svgResponse(await renderPlan(plan, deps.pack.loadFile), { cacheControl, etag });
  if (deps.cache && !result.stale) deps.waitUntil(deps.cache.put(cacheKey, response.clone()));
  return response;
}

async function allowFetch(request: Request, limiter: RateLimiter | null): Promise<void> {
  if (!limiter) return;
  const ip = request.headers.get('cf-connecting-ip') ?? 'unknown';
  const { success } = await limiter.limit({ key: ip });
  if (!success) throw new TooManyRequestsError('Too many new statues requested from this network.');
}

async function errorResponse(
  error: unknown,
  theme: ThemeOption,
  deps: HandlerDependencies,
): Promise<Response> {
  if (error instanceof TooManyRequestsError) {
    return placeholder(deps, theme, AWAITING_CHISEL, HTTP.tooManyRequests, CACHE_DEGRADED, {
      'retry-after': RETRY_AFTER_SECONDS,
    });
  }
  if (!(error instanceof CarvedError)) throw error;
  switch (error.code) {
    case 'USER_NOT_FOUND':
      return placeholder(deps, theme, 'GitHub user not found', HTTP.notFound, CACHE_ERROR);
    case 'ORGANIZATION':
      return placeholder(
        deps,
        theme,
        'Organizations are not supported',
        HTTP.notFound,
        CACHE_ERROR,
      );
    case 'INVALID_INPUT':
      return placeholder(deps, theme, 'Not a valid GitHub username', HTTP.badRequest, CACHE_ERROR);
    default:
      deps.logError('GitHub request failed', error);
      return placeholder(deps, theme, AWAITING_CHISEL, HTTP.serviceUnavailable, CACHE_DEGRADED, {
        'retry-after': RETRY_AFTER_SECONDS,
      });
  }
}

async function placeholder(
  deps: HandlerDependencies,
  theme: ThemeOption,
  message: string,
  status: number,
  cacheControl: string,
  headers: Record<string, string> = {},
): Promise<Response> {
  const plan = planPlaceholder({ manifest: await deps.pack.manifest(), theme, message });
  return svgResponse(await renderPlan(plan, deps.pack.loadFile), { status, cacheControl, headers });
}
