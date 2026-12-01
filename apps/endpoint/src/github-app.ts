import { CarvedError, type FetchLike } from '@carved/core';
import { z } from 'zod';

const GITHUB_API = 'https://api.github.com';
const MS_PER_SECOND = 1000;
/** GitHub rejects app JWTs that live longer than 10 minutes; allow for clock drift. */
const JWT_BACKDATE_S = 60;
const JWT_LIFETIME_S = 9 * 60;
/** Refresh installation tokens (valid for an hour) this long before they expire. */
const TOKEN_REFRESH_MARGIN_MS = 5 * 60 * MS_PER_SECOND;
/** DER encoding of the rsaEncryption algorithm identifier, for wrapping PKCS#1 keys. */
const RSA_ALGORITHM_IDENTIFIER = Uint8Array.of(
  0x30,
  0x0d,
  0x06,
  0x09,
  0x2a,
  0x86,
  0x48,
  0x86,
  0xf7,
  0x0d,
  0x01,
  0x01,
  0x01,
  0x05,
  0x00,
);
const DER_SEQUENCE = 0x30;
const DER_OCTET_STRING = 0x04;
const DER_VERSION_ZERO = Uint8Array.of(0x02, 0x01, 0x00);

const tokenResponseSchema = z.object({ token: z.string().min(1), expires_at: z.iso.datetime() });

export interface GitHubAppConfig {
  readonly appId: string;
  readonly installationId: string;
  readonly privateKeyPem: string;
  readonly fetch: FetchLike;
  readonly now: () => Date;
}

/**
 * Returns a function that yields a valid installation access token, minting
 * a new one only when the cached token is close to expiry.
 */
export function installationTokenProvider(config: GitHubAppConfig): () => Promise<string> {
  let cached: { token: string; refreshAt: number } | null = null;
  let pending: Promise<string> | null = null;

  return () => {
    if (cached && config.now().getTime() < cached.refreshAt) return Promise.resolve(cached.token);
    pending ??= mintInstallationToken(config)
      .then(({ token, expiresAt }) => {
        cached = { token, refreshAt: expiresAt - TOKEN_REFRESH_MARGIN_MS };
        return token;
      })
      .finally(() => {
        pending = null;
      });
    return pending;
  };
}

async function mintInstallationToken(
  config: GitHubAppConfig,
): Promise<{ token: string; expiresAt: number }> {
  if (!config.appId || !config.installationId || !config.privateKeyPem) {
    throw new CarvedError('UNAUTHORIZED', 'The GitHub App credentials are not configured.');
  }
  const jwt = await createAppJwt(config.appId, config.privateKeyPem, config.now());
  const response = await config.fetch(
    `${GITHUB_API}/app/installations/${encodeURIComponent(config.installationId)}/access_tokens`,
    {
      method: 'POST',
      headers: {
        accept: 'application/vnd.github+json',
        authorization: `Bearer ${jwt}`,
        'user-agent': 'github-carved',
      },
      body: '',
    },
  );
  if (!response.ok) {
    throw new CarvedError(
      'UNAUTHORIZED',
      `Could not get a GitHub App installation token (HTTP ${response.status}).`,
    );
  }
  const parsed = tokenResponseSchema.safeParse(await response.json());
  if (!parsed.success) {
    throw new CarvedError('BAD_RESPONSE', 'GitHub returned an unexpected installation token.');
  }
  return { token: parsed.data.token, expiresAt: Date.parse(parsed.data.expires_at) };
}

/** An RS256 JWT identifying the GitHub App, as described in GitHub's App auth docs. */
export async function createAppJwt(
  appId: string,
  privateKeyPem: string,
  now: Date,
): Promise<string> {
  const issuedAt = Math.floor(now.getTime() / MS_PER_SECOND) - JWT_BACKDATE_S;
  const header = base64UrlEncode(encodeJson({ alg: 'RS256', typ: 'JWT' }));
  const payload = base64UrlEncode(
    encodeJson({ iat: issuedAt, exp: issuedAt + JWT_LIFETIME_S, iss: appId }),
  );
  const key = await crypto.subtle.importKey(
    'pkcs8',
    pemToPkcs8(privateKeyPem),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signingInput = `${header}.${payload}`;
  const signature = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    key,
    new TextEncoder().encode(signingInput),
  );
  return `${signingInput}.${base64UrlEncode(new Uint8Array(signature))}`;
}

/**
 * Web Crypto only imports PKCS#8, but GitHub hands out PKCS#1 ("RSA PRIVATE
 * KEY") PEMs, so those are wrapped in a PKCS#8 envelope.
 */
export function pemToPkcs8(pem: string): ArrayBuffer {
  const match = /-----BEGIN (RSA )?PRIVATE KEY-----([\s\S]+?)-----END \1?PRIVATE KEY-----/.exec(
    pem.replace(/\\n/g, '\n'),
  );
  if (!match?.[2]) {
    throw new CarvedError('UNAUTHORIZED', 'GITHUB_APP_PRIVATE_KEY is not a PEM private key.');
  }
  const der = base64Decode(match[2].replace(/\s/g, ''));
  const pkcs8 = match[1]
    ? derElement(
        DER_SEQUENCE,
        concat(DER_VERSION_ZERO, RSA_ALGORITHM_IDENTIFIER, derElement(DER_OCTET_STRING, der)),
      )
    : der;
  return pkcs8.buffer.slice(pkcs8.byteOffset, pkcs8.byteOffset + pkcs8.byteLength) as ArrayBuffer;
}

function derElement(tag: number, content: Uint8Array): Uint8Array {
  const length = content.length;
  let lengthBytes: number[];
  if (length < 0x80) {
    lengthBytes = [length];
  } else {
    const bytes: number[] = [];
    for (let remaining = length; remaining > 0; remaining >>= 8) bytes.unshift(remaining & 0xff);
    lengthBytes = [0x80 | bytes.length, ...bytes];
  }
  return concat(Uint8Array.of(tag, ...lengthBytes), content);
}

function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

const encodeJson = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64Decode(text: string): Uint8Array {
  const binary = atob(text);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}
