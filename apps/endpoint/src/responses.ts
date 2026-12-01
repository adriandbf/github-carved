/** Cache policy for a normal image: a day at the edge, then a week of stale-while-revalidate. */
export const CACHE_FRESH = 'public, s-maxage=86400, stale-while-revalidate=604800';
/** Fallback images (GitHub unavailable) should be replaced soon. */
export const CACHE_DEGRADED = 'public, s-maxage=300';
/** Errors such as unknown users rarely change but shouldn't stick forever. */
export const CACHE_ERROR = 'public, s-maxage=3600';

const SVG_HEADERS: Readonly<Record<string, string>> = {
  'content-type': 'image/svg+xml; charset=utf-8',
  'x-content-type-options': 'nosniff',
  // The SVG is self-contained; forbid anything else in case it is opened directly.
  'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:",
};
const ETAG_HEX_LENGTH = 32;
const HTTP_NOT_MODIFIED = 304;

export interface SvgResponseOptions {
  readonly status?: number;
  readonly cacheControl: string;
  readonly etag?: string;
  readonly headers?: Readonly<Record<string, string>>;
}

export function svgResponse(svg: string, options: SvgResponseOptions): Response {
  const headers = new Headers({
    ...SVG_HEADERS,
    'cache-control': options.cacheControl,
    ...options.headers,
  });
  if (options.etag) headers.set('etag', options.etag);
  return new Response(svg, { status: options.status ?? 200, headers });
}

/** A strong ETag derived from everything the rendered SVG depends on. */
export async function etagFor(fingerprint: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(fingerprint));
  const hex = [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
  return `"${hex.slice(0, ETAG_HEX_LENGTH)}"`;
}

/** Whether an If-None-Match header lists `etag` (weak or strong) or `*`. */
export function matchesIfNoneMatch(header: string | null, etag: string | null): boolean {
  if (header === null || etag === null) return false;
  const bare = etag.replace(/^W\//, '');
  return header
    .split(',')
    .map((tag) => tag.trim().replace(/^W\//, ''))
    .some((tag) => tag === '*' || tag === bare);
}

/** Answers a conditional GET with 304 when the client already has this response. */
export function conditional(request: Request, response: Response): Response {
  const etag = response.headers.get('etag');
  if (!matchesIfNoneMatch(request.headers.get('if-none-match'), etag)) return response;
  const headers = new Headers({ 'cache-control': response.headers.get('cache-control') ?? '' });
  if (etag) headers.set('etag', etag);
  return new Response(null, { status: HTTP_NOT_MODIFIED, headers });
}

/** HEAD gets the same status and headers as GET, without the body. */
export function withoutBodyForHead(request: Request, response: Response): Response {
  if (request.method !== 'HEAD' || response.body === null) return response;
  return new Response(null, { status: response.status, headers: response.headers });
}

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

export function textResponse(
  text: string,
  status: number,
  headers: Record<string, string> = {},
): Response {
  return new Response(text, {
    status,
    headers: { 'content-type': 'text/plain; charset=utf-8', ...headers },
  });
}

/** Pack files are addressed by version, so they never change. */
export const CACHE_IMMUTABLE = 'public, max-age=31536000, immutable';

const PAGE_CSP =
  "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'";

export function htmlResponse(html: string, status: number, cacheControl: string): Response {
  return new Response(html, {
    status,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': cacheControl,
      'content-security-policy': PAGE_CSP,
      'x-content-type-options': 'nosniff',
    },
  });
}

export function binaryResponse(
  bytes: Uint8Array,
  contentType: string,
  cacheControl: string,
): Response {
  // Copy into an ArrayBuffer-backed view, which is what Response accepts.
  return new Response(new Uint8Array(bytes), {
    headers: {
      'content-type': contentType,
      'cache-control': cacheControl,
      'x-content-type-options': 'nosniff',
    },
  });
}
