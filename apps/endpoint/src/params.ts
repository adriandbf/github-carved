import { isValidLogin, type RequestedMode } from '@carved/core';
import type { ThemeOption } from '@carved/render';

export interface CarvedParams {
  readonly login: string;
  readonly theme: ThemeOption;
  readonly year: number;
  readonly mode: RequestedMode;
  readonly caption: boolean;
  /** A statue id the viewer asked for, or null to pick one from the contributor style. */
  readonly statue: string | null;
}

/** A malformed request; the message is shown to the user in the placeholder image. */
export class InvalidRequestError extends Error {
  override readonly name = 'InvalidRequestError';
}

const CARVED_ROUTE = /^\/carved\/([^/]+)\.svg$/;
const THEMES: readonly ThemeOption[] = ['light', 'dark', 'auto'];
const MODES: readonly RequestedMode[] = ['monthly', 'wrapped', 'auto'];
const FIRST_YEAR = 2008;
const SUPPORTED_PARAMS = new Set(['theme', 'year', 'mode', 'caption', 'statue']);
const STATUE_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** The username in a `/carved/:username.svg` path, or null if the path doesn't match. */
export function matchCarvedRoute(pathname: string): string | null {
  const match = CARVED_ROUTE.exec(pathname);
  return match?.[1] === undefined ? null : decodeURIComponent(match[1]);
}

const oneOf = <T extends string>(allowed: readonly T[], value: string, label: string): T => {
  if ((allowed as readonly string[]).includes(value)) return value as T;
  throw new InvalidRequestError(`Unknown ${label} "${value}"`);
};

export function parseCarvedParams(
  username: string,
  query: URLSearchParams,
  currentYear: number,
): CarvedParams {
  if (!isValidLogin(username)) throw new InvalidRequestError('Not a valid GitHub username');
  for (const key of query.keys()) {
    if (!SUPPORTED_PARAMS.has(key)) throw new InvalidRequestError(`Unknown option "${key}"`);
  }
  const yearText = query.get('year');
  const year = yearText === null ? currentYear : Number(yearText);
  if (!Number.isInteger(year) || year < FIRST_YEAR || year > currentYear) {
    throw new InvalidRequestError(`Year must be ${FIRST_YEAR}–${currentYear}`);
  }
  const caption = query.get('caption') ?? 'true';
  if (caption !== 'true' && caption !== 'false') {
    throw new InvalidRequestError('caption must be true or false');
  }
  return {
    login: username,
    theme: oneOf(THEMES, query.get('theme') ?? 'light', 'theme'),
    year,
    mode: oneOf(MODES, query.get('mode') ?? 'auto', 'mode'),
    caption: caption === 'true',
    statue: parseStatue(query),
  };
}

/**
 * One cache entry per distinct image: the login is lower-cased and every
 * option is spelled out, so equivalent URLs share a cache entry.
 */
export function responseCacheKey(params: CarvedParams, pack: string): string {
  const query = new URLSearchParams({
    theme: params.theme,
    year: String(params.year),
    mode: params.mode,
    caption: String(params.caption),
    statue: params.statue ?? '',
    pack,
  });
  return `https://cache.github-carved.internal/carved/${params.login.toLowerCase()}.svg?${query.toString()}`;
}

const WRAPPED_ROUTE = /^\/wrapped\/([^/]+)\/(\d{4})$/;
/** `/packs/<pack id>@<version>/<file path>`; paths are plain relative pack paths. */
const PACK_FILE_ROUTE =
  /^\/packs\/([a-z0-9]+(?:-[a-z0-9]+)*)@(\d+\.\d+\.\d+)\/((?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_.-]+)$/;

/** The username and year in a `/wrapped/:username/:year` path, or null. */
export function matchWrappedRoute(pathname: string): { username: string; year: string } | null {
  const match = WRAPPED_ROUTE.exec(pathname);
  if (!match?.[1] || !match[2]) return null;
  return { username: decodeURIComponent(match[1]), year: match[2] };
}

/** The optional `?statue=` choice; unknown ids are rejected against the pack later. */
export function parseStatue(query: URLSearchParams): string | null {
  const statue = query.get('statue');
  if (statue === null || statue === '') return null;
  if (!STATUE_ID.test(statue)) throw new InvalidRequestError('Not a valid statue id');
  return statue;
}

export function parseWrappedParams(
  username: string,
  yearText: string,
  currentYear: number,
): { login: string; year: number } {
  if (!isValidLogin(username)) throw new InvalidRequestError('Not a valid GitHub username');
  const year = Number(yearText);
  if (year < FIRST_YEAR || year > currentYear) {
    throw new InvalidRequestError(`Year must be ${FIRST_YEAR}–${currentYear}`);
  }
  return { login: username, year };
}

/** The pack, version and file in a `/packs/<id>@<version>/<path>` path, or null. */
export function matchPackFileRoute(
  pathname: string,
): { packId: string; version: string; path: string } | null {
  const match = PACK_FILE_ROUTE.exec(pathname);
  if (!match?.[1] || !match[2] || !match[3] || match[3].split('/').includes('..')) return null;
  return { packId: match[1], version: match[2], path: match[3] };
}

export function wrappedCacheKey(
  login: string,
  year: number,
  pack: string,
  statue: string | null = null,
): string {
  const query = new URLSearchParams({ statue: statue ?? '', pack });
  return `https://cache.github-carved.internal/wrapped/${login.toLowerCase()}/${year}?${query.toString()}`;
}
