import { CarvedError, fetchContributionHistory, RULES_V1, type FetchLike } from '@carved/core';
import {
  planFingerprint,
  planPlaceholder,
  planStatue,
  planWrapped,
  primaryFamily,
  renderPlan,
  renderStatuePlan,
  renderWrappedPage,
  revealFramePaths,
  type ThemeOption,
} from '@carved/render';
import {
  findStatue,
  frameMimeType,
  ManifestError,
  MANIFEST_FILE,
  type StyleManifest,
} from '@carved/style-packs';

import type { KvStore, RateLimiter, ResponseCache } from './bindings';
import { getHistory, TooManyRequestsError, type HistoryResult } from './history-cache';
import type { PackSource } from './packs';
import {
  InvalidRequestError,
  matchCarvedRoute,
  matchPackFileRoute,
  matchWrappedRoute,
  parseCarvedParams,
  parseStatue,
  parseWrappedParams,
  responseCacheKey,
  wrappedCacheKey,
  type CarvedParams,
} from './params';
import {
  binaryResponse,
  CACHE_DEGRADED,
  CACHE_ERROR,
  CACHE_FRESH,
  CACHE_IMMUTABLE,
  conditional,
  etagFor,
  htmlResponse,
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

const NOT_FOUND_HELP = 'Not found. Use /carved/<username>.svg or /wrapped/<username>/<year>';

/** Routes `/health`, `/carved/:username.svg`, `/wrapped/:username/:year` and `/packs/…`. */
export async function handleRequest(
  request: Request,
  deps: HandlerDependencies,
): Promise<Response> {
  const url = new URL(request.url);
  if (url.pathname === '/health') return jsonResponse({ status: 'ok' });
  const username = matchCarvedRoute(url.pathname);
  const wrapped = matchWrappedRoute(url.pathname);
  const packFile = matchPackFileRoute(url.pathname);
  if (username === null && wrapped === null && packFile === null) {
    return textResponse(NOT_FOUND_HELP, HTTP.notFound);
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return textResponse('Method not allowed', HTTP.methodNotAllowed, { allow: 'GET, HEAD' });
  }
  let response: Response;
  if (username !== null) response = await serveStatue(request, url, username, deps);
  else if (wrapped !== null) response = await serveWrappedPage(url, wrapped, request, deps);
  else response = await servePackFile(packFile!, deps);
  return withoutBodyForHead(request, response);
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
  if (params.statue !== null && !hasStatue(manifest, params.statue)) {
    return placeholder(
      deps,
      params.theme,
      `Unknown statue "${params.statue}"`,
      HTTP.badRequest,
      CACHE_ERROR,
    );
  }

  const pack = `${manifest.id}@${manifest.version}`;
  const cacheKey = responseCacheKey(params, pack);
  const cached = await deps.cache?.match(cacheKey);
  if (cached) return conditional(request, cached);

  let result: HistoryResult;
  try {
    result = await loadHistory(request, params.login, params.year, deps);
  } catch (error) {
    return errorResponse(error, params.theme, deps);
  }

  const { plan } = await planStatue({
    history: result.history,
    year: params.year,
    asOf: now.toISOString().slice(0, 10),
    mode: params.mode,
    theme: params.theme,
    caption: params.caption,
    manifest,
    rules: RULES_V1,
    statue: params.statue,
  });
  const etag = await etagFor(planFingerprint(plan));
  const cacheControl = result.stale ? CACHE_DEGRADED : CACHE_FRESH;
  const notModified = conditional(
    request,
    new Response(null, { headers: { etag, 'cache-control': cacheControl } }),
  );
  if (notModified.status !== 200) return notModified;

  const response = svgResponse(await renderStatuePlan(plan, deps.pack.loadFile), {
    cacheControl,
    etag,
  });
  if (deps.cache && !result.stale) deps.waitUntil(deps.cache.put(cacheKey, response.clone()));
  return response;
}

function loadHistory(
  request: Request,
  login: string,
  year: number,
  deps: HandlerDependencies,
): Promise<HistoryResult> {
  return getHistory(deps.kv, {
    login,
    year,
    now: deps.now(),
    allowFetch: () => allowFetch(request, deps.limiter),
    fetchFromGitHub: async () =>
      fetchContributionHistory({ login, year, token: await deps.getToken(), fetch: deps.fetch }),
    logError: deps.logError,
  });
}

/** The full stage-by-stage Wrapped page; its frames load from the versioned pack route. */
async function serveWrappedPage(
  url: URL,
  route: { username: string; year: string },
  request: Request,
  deps: HandlerDependencies,
): Promise<Response> {
  const now = deps.now();
  let params: { login: string; year: number };
  let requestedStatue: string | null;
  try {
    params = parseWrappedParams(route.username, route.year, now.getUTCFullYear());
    requestedStatue = parseStatue(url.searchParams);
  } catch (error) {
    if (!(error instanceof InvalidRequestError)) throw error;
    return errorPage(error.message, HTTP.badRequest);
  }
  const manifest = await deps.pack.manifest();
  if (requestedStatue !== null && !hasStatue(manifest, requestedStatue)) {
    return errorPage(`Unknown statue "${requestedStatue}".`, HTTP.badRequest);
  }
  const pack = `${manifest.id}@${manifest.version}`;
  const cacheKey = wrappedCacheKey(params.login, params.year, pack, requestedStatue);
  const cached = await deps.cache?.match(cacheKey);
  if (cached) return cached;

  let result: HistoryResult;
  try {
    result = await loadHistory(request, params.login, params.year, deps);
  } catch (error) {
    return wrappedErrorPage(error, deps);
  }
  const wrapped = await planWrapped({
    history: result.history,
    year: params.year,
    asOf: now.toISOString().slice(0, 10),
    mode: 'wrapped',
    theme: 'light',
    caption: true,
    manifest,
    rules: RULES_V1,
    statue: requestedStatue,
  });
  const statueId = wrapped.summary.statueId;
  const statue = findStatue(primaryFamily(manifest), statueId);
  const frameUrl = (path: string) => `${url.origin}/packs/${pack}/${path}`;
  const light = revealFramePaths(manifest, statueId, 'light', wrapped.finish).map(frameUrl);
  const dark = revealFramePaths(manifest, statueId, 'dark', wrapped.finish).map(frameUrl);
  const login = result.history.login;
  const html = renderWrappedPage({
    login,
    year: params.year,
    statueName: wrapped.statueName,
    caption: wrapped.plan.caption,
    cards: wrapped.plan.cards,
    stages: light.map((lightUrl, index) => ({ light: lightUrl, dark: dark[index] ?? lightUrl })),
    pageUrl: `${url.origin}/wrapped/${login}/${params.year}`,
    shareImageUrl: light.at(-1) ?? '',
    readmeImageUrl: `${url.origin}/carved/${login}.svg?year=${params.year}&mode=wrapped`,
    credit: statue.credit,
  });
  const response = htmlResponse(html, 200, result.stale ? CACHE_DEGRADED : CACHE_FRESH);
  if (deps.cache && !result.stale) deps.waitUntil(deps.cache.put(cacheKey, response.clone()));
  return response;
}

/** Serves files of the deployed pack only, at its exact version. */
async function servePackFile(
  route: { packId: string; version: string; path: string },
  deps: HandlerDependencies,
): Promise<Response> {
  const manifest = await deps.pack.manifest();
  if (route.packId !== manifest.id || route.version !== manifest.version) {
    return textResponse('Unknown style pack version', HTTP.notFound);
  }
  try {
    const bytes = await deps.pack.loadFile(route.path);
    const type = route.path === MANIFEST_FILE ? 'application/json' : frameMimeType(route.path);
    return binaryResponse(bytes, type, CACHE_IMMUTABLE);
  } catch (error) {
    if (!(error instanceof ManifestError)) throw error;
    return textResponse('Not found', HTTP.notFound);
  }
}

function wrappedErrorPage(error: unknown, deps: HandlerDependencies): Response {
  if (error instanceof TooManyRequestsError) {
    return errorPage(
      'Too many new statues requested from your network. Try again in a minute.',
      HTTP.tooManyRequests,
    );
  }
  if (!(error instanceof CarvedError)) throw error;
  switch (error.code) {
    case 'USER_NOT_FOUND':
      return errorPage('That GitHub user was not found.', HTTP.notFound);
    case 'ORGANIZATION':
      return errorPage('Organizations are not supported, only personal accounts.', HTTP.notFound);
    case 'INVALID_INPUT':
      return errorPage('Not a valid GitHub username.', HTTP.badRequest);
    default:
      deps.logError('GitHub request failed', error);
      return errorPage(
        'The block is awaiting the chisel: GitHub is unavailable right now. Try again soon.',
        HTTP.serviceUnavailable,
      );
  }
}

function errorPage(message: string, status: number): Response {
  const escaped = message.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>GitHub Carved</title></head><body style="font-family:sans-serif;max-width:640px;margin:48px auto;padding:0 16px"><h1>GitHub Carved</h1><p>${escaped}</p></body></html>`;
  return htmlResponse(
    html,
    status,
    status >= 500 || status === HTTP.tooManyRequests ? CACHE_DEGRADED : CACHE_ERROR,
  );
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

function hasStatue(manifest: StyleManifest, statue: string): boolean {
  return manifest.families.some((family) =>
    family.statues.some((candidate) => candidate.id === statue),
  );
}
