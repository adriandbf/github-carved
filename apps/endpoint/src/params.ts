import { isValidLogin, type RequestedMode } from '@carved/core';
import type { ThemeOption } from '@carved/render';

export interface CarvedParams {
  readonly login: string;
  readonly theme: ThemeOption;
  readonly year: number;
  readonly mode: RequestedMode;
  readonly caption: boolean;
}

/** A malformed request; the message is shown to the user in the placeholder image. */
export class InvalidRequestError extends Error {
  override readonly name = 'InvalidRequestError';
}

const CARVED_ROUTE = /^\/carved\/([^/]+)\.svg$/;
const THEMES: readonly ThemeOption[] = ['light', 'dark', 'auto'];
const MODES: readonly RequestedMode[] = ['monthly', 'wrapped', 'auto'];
const FIRST_YEAR = 2008;
const SUPPORTED_PARAMS = new Set(['theme', 'year', 'mode', 'caption']);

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
    pack,
  });
  return `https://cache.github-carved.internal/carved/${params.login.toLowerCase()}.svg?${query.toString()}`;
}
