import { describe, expect, it } from 'vitest';

import {
  matchCarvedRoute,
  matchPackFileRoute,
  matchWrappedRoute,
  parseCarvedParams,
  parseWrappedParams,
  responseCacheKey,
} from '../src/params';

const query = (text: string) => new URLSearchParams(text);

describe('matchCarvedRoute', () => {
  it.each([
    ['/carved/adrian.svg', 'adrian'],
    ['/carved/Adrian-DB.svg', 'Adrian-DB'],
    ['/carved/adrian', null],
    ['/carved/a/b.svg', null],
    ['/other/adrian.svg', null],
  ])('%s → %s', (path, expected) => {
    expect(matchCarvedRoute(path)).toBe(expected);
  });
});

describe('parseCarvedParams', () => {
  it('applies defaults', () => {
    expect(parseCarvedParams('adrian', query(''), 2026)).toEqual({
      login: 'adrian',
      theme: 'light',
      year: 2026,
      mode: 'auto',
      caption: true,
      statue: null,
    });
  });

  it('reads every option', () => {
    expect(
      parseCarvedParams('adrian', query('theme=auto&year=2024&mode=wrapped&caption=false'), 2026),
    ).toEqual({
      login: 'adrian',
      theme: 'auto',
      year: 2024,
      mode: 'wrapped',
      caption: false,
      statue: null,
    });
  });

  it.each([
    ['adrian_x', '', /valid GitHub username/],
    ['adrian', 'theme=sepia', /Unknown theme "sepia"/],
    ['adrian', 'mode=weekly', /Unknown mode/],
    ['adrian', 'year=2027', /Year must be 2008–2026/],
    ['adrian', 'year=abc', /Year must be/],
    ['adrian', 'caption=yes', /caption must be true or false/],
    ['adrian', 'size=big', /Unknown option "size"/],
  ])('rejects %s?%s', (username, text, message) => {
    expect(() => parseCarvedParams(username, query(text), 2026)).toThrow(message);
  });
});

describe('responseCacheKey', () => {
  it('normalizes the login and spells out every option', () => {
    const upper = responseCacheKey(parseCarvedParams('Adrian', query(''), 2026), 'geo@1.0.0');
    const lower = responseCacheKey(
      parseCarvedParams('adrian', query('theme=light&year=2026'), 2026),
      'geo@1.0.0',
    );
    expect(upper).toBe(lower);
    expect(upper).toBe(
      'https://cache.github-carved.internal/carved/adrian.svg?theme=light&year=2026&mode=auto&caption=true&statue=&pack=geo%401.0.0',
    );
  });
});

describe('matchWrappedRoute and parseWrappedParams', () => {
  it('matches /wrapped/:username/:year', () => {
    expect(matchWrappedRoute('/wrapped/adrian/2025')).toEqual({ username: 'adrian', year: '2025' });
    expect(matchWrappedRoute('/wrapped/adrian')).toBeNull();
    expect(matchWrappedRoute('/wrapped/adrian/25')).toBeNull();
  });

  it('validates the username and year', () => {
    expect(parseWrappedParams('adrian', '2025', 2026)).toEqual({ login: 'adrian', year: 2025 });
    expect(() => parseWrappedParams('bad_name', '2025', 2026)).toThrow(/valid GitHub username/);
    expect(() => parseWrappedParams('adrian', '2027', 2026)).toThrow(/Year must be 2008–2026/);
  });
});

describe('matchPackFileRoute', () => {
  it('matches versioned pack files', () => {
    expect(
      matchPackFileRoute('/packs/geo-placeholder@1.0.0/statues/sphere-01/light/35-rough.png'),
    ).toEqual({
      packId: 'geo-placeholder',
      version: '1.0.0',
      path: 'statues/sphere-01/light/35-rough.png',
    });
  });

  it.each([
    '/packs/geo-placeholder/statues/a.png',
    '/packs/geo-placeholder@1.0.0/../secrets.txt',
    '/packs/geo-placeholder@1.0.0/statues/../../x.png',
    '/packs/Geo@1.0.0/a.png',
    '/packs/geo@1.0.0/a b.png',
  ])('rejects %s', (path) => {
    expect(matchPackFileRoute(path)).toBeNull();
  });
});

describe('statue choice', () => {
  it('reads ?statue= and rejects malformed ids', () => {
    expect(parseCarvedParams('adrian', query('statue=spire-01'), 2026).statue).toBe('spire-01');
    expect(() => parseCarvedParams('adrian', query('statue=../x'), 2026)).toThrow(
      /Not a valid statue id/,
    );
  });
});
