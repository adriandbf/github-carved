import { describe, expect, it } from 'vitest';

import { matchCarvedRoute, parseCarvedParams, responseCacheKey } from '../src/params';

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
      'https://cache.github-carved.internal/carved/adrian.svg?theme=light&year=2026&mode=auto&caption=true&pack=geo%401.0.0',
    );
  });
});
