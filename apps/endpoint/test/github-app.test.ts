import { createPublicKey, generateKeyPairSync, verify } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';

import type { FetchLike } from '@carved/core';

import { createAppJwt, installationTokenProvider } from '../src/github-app';

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const PKCS1_PEM = privateKey.export({ type: 'pkcs1', format: 'pem' }).toString();
const PKCS8_PEM = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
const NOW = new Date('2026-11-30T12:00:00Z');

function decodeJwt(jwt: string) {
  const [header = '', payload = '', signature = ''] = jwt.split('.');
  const valid = verify(
    'RSA-SHA256',
    Buffer.from(`${header}.${payload}`),
    createPublicKey(privateKey),
    Buffer.from(signature, 'base64url'),
  );
  return {
    header: JSON.parse(Buffer.from(header, 'base64url').toString()) as unknown,
    payload: JSON.parse(Buffer.from(payload, 'base64url').toString()) as unknown,
    valid,
  };
}

describe('createAppJwt', () => {
  it.each([
    ['PKCS#1', PKCS1_PEM],
    ['PKCS#8', PKCS8_PEM],
    ['PKCS#1 with escaped newlines', PKCS1_PEM.replace(/\n/g, '\\n')],
  ])('signs a verifiable RS256 JWT from a %s key', async (_label, pem) => {
    const { header, payload, valid } = decodeJwt(await createAppJwt('12345', pem, NOW));
    expect(valid).toBe(true);
    expect(header).toEqual({ alg: 'RS256', typ: 'JWT' });
    const issuedAt = NOW.getTime() / 1000 - 60;
    expect(payload).toEqual({ iat: issuedAt, exp: issuedAt + 540, iss: '12345' });
  });

  it('rejects a value that is not a PEM key', async () => {
    await expect(createAppJwt('1', 'not a key', NOW)).rejects.toThrow(/not a PEM private key/);
  });
});

describe('installationTokenProvider', () => {
  const tokenResponse = (token: string, expiresAt: Date) =>
    Response.json({ token, expires_at: expiresAt.toISOString().replace(/\.\d{3}Z$/, 'Z') });

  function setup(responses: (() => Response)[]) {
    let now = NOW;
    const fetch = vi.fn<FetchLike>(() => Promise.resolve(responses.shift()!()));
    const getToken = installationTokenProvider({
      appId: '12345',
      installationId: '678',
      privateKeyPem: PKCS1_PEM,
      fetch,
      now: () => now,
    });
    return { fetch, getToken, advance: (ms: number) => (now = new Date(now.getTime() + ms)) };
  }

  it('mints a token for the installation and reuses it until close to expiry', async () => {
    const hour = new Date(NOW.getTime() + 3_600_000);
    const { fetch, getToken, advance } = setup([
      () => tokenResponse('first', hour),
      () => tokenResponse('second', hour),
    ]);
    expect(await getToken()).toBe('first');
    advance(50 * 60_000);
    expect(await getToken()).toBe('first');
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0]![0]).toBe(
      'https://api.github.com/app/installations/678/access_tokens',
    );
    expect(fetch.mock.calls[0]![1].headers.authorization).toMatch(
      /^Bearer [\w-]+\.[\w-]+\.[\w-]+$/,
    );
    advance(6 * 60_000);
    expect(await getToken()).toBe('second');
  });

  it('shares one request between concurrent callers', async () => {
    const { fetch, getToken } = setup([
      () => tokenResponse('only', new Date(NOW.getTime() + 3_600_000)),
    ]);
    expect(await Promise.all([getToken(), getToken(), getToken()])).toEqual([
      'only',
      'only',
      'only',
    ]);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('reports a rejected app as UNAUTHORIZED and retries next time', async () => {
    const { getToken } = setup([
      () => new Response('', { status: 401 }),
      () => tokenResponse('ok', new Date(NOW.getTime() + 3_600_000)),
    ]);
    await expect(getToken()).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    expect(await getToken()).toBe('ok');
  });

  it('reports missing configuration clearly', async () => {
    const getToken = installationTokenProvider({
      appId: '',
      installationId: '',
      privateKeyPem: '',
      fetch: vi.fn<FetchLike>(),
      now: () => NOW,
    });
    await expect(getToken()).rejects.toThrow(/credentials are not configured/);
  });
});
