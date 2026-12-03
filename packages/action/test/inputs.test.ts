import { describe, expect, it } from 'vitest';

import { InputError, parseInputs, parseOutputs, parseYear, type RawInputs } from '../src/inputs';

const raw: RawInputs = {
  githubUserName: 'adrian',
  githubToken: 'test-token',
  outputs: 'dist/carved-light.svg\ndist/carved-dark.svg?theme=dark\n',
  mode: 'auto',
  year: '',
  stylePack: 'geo-placeholder',
  caption: true,
  pushToBranch: 'output',
  updateReadme: false,
  statue: '',
};

describe('parseOutputs', () => {
  it('parses paths with theme and mode options', () => {
    expect(
      parseOutputs(' dist/a.svg \n\ndist/b.svg?theme=dark&mode=wrapped\ndist/c.svg?theme=auto'),
    ).toEqual([
      { path: 'dist/a.svg', kind: 'svg', theme: 'light', mode: null },
      { path: 'dist/b.svg', kind: 'svg', theme: 'dark', mode: 'wrapped' },
      { path: 'dist/c.svg', kind: 'svg', theme: 'auto', mode: null },
    ]);
  });

  it('accepts Wrapped share images and reveal videos', () => {
    expect(parseOutputs('dist/share.png\ndist/reveal.gif?theme=dark\ndist/reveal.MP4')).toEqual([
      { path: 'dist/share.png', kind: 'png', theme: 'light', mode: null },
      { path: 'dist/reveal.gif', kind: 'gif', theme: 'dark', mode: null },
      { path: 'dist/reveal.MP4', kind: 'mp4', theme: 'light', mode: null },
    ]);
  });

  it.each([
    ['', /lists no files/],
    ['dist/a.jpg', /must end in \.svg, \.png, \.gif or \.mp4/],
    ['dist/noextension', /must end in/],
    ['dist/a.gif?theme=auto', /Invalid theme for dist\/a.gif "auto"/],
    ['dist/a.mp4?mode=monthly', /always a Wrapped mp4; remove \?mode=/],
    ['dist/a.svg?theme=sepia', /Invalid theme for dist\/a.svg "sepia"/],
    ['dist/a.svg?mode=weekly', /Invalid mode/],
    ['dist/a.svg?size=big', /Unknown option "size"/],
  ])('rejects %j', (text, message) => {
    expect(() => parseOutputs(text)).toThrow(message);
  });
});

describe('parseYear', () => {
  it('defaults to the current year', () => {
    expect(parseYear('', 2026)).toBe(2026);
  });

  it('accepts past years', () => {
    expect(parseYear('2024', 2026)).toBe(2024);
  });

  it.each(['2027', '2007', '20x4', '2024.5'])('rejects %j', (text) => {
    expect(() => parseYear(text, 2026)).toThrow(InputError);
  });
});

describe('parseInputs', () => {
  it('builds a config from the raw inputs', () => {
    expect(parseInputs(raw, 2026)).toMatchObject({
      userName: 'adrian',
      mode: 'auto',
      year: 2026,
      caption: true,
    });
  });

  it('defaults a blank mode to auto', () => {
    expect(parseInputs({ ...raw, mode: ' ' }, 2026).mode).toBe('auto');
  });

  it.each([
    [{ githubUserName: ' ' }, /github_user_name is required/],
    [{ githubToken: '' }, /github_token is empty/],
    [{ stylePack: '../secrets' }, /Invalid style_pack/],
    [{ mode: 'weekly' }, /Invalid mode "weekly"/],
  ])('rejects %j', (override, message) => {
    expect(() => parseInputs({ ...raw, ...override }, 2026)).toThrow(message);
  });
});

describe('publishing inputs', () => {
  it('publishes to the output branch by default and can be turned off', () => {
    expect(parseInputs(raw, 2026).pushToBranch).toBe('output');
    expect(parseInputs({ ...raw, pushToBranch: ' ' }, 2026).pushToBranch).toBeNull();
  });

  it.each(['../main', 'a..b', 'with space', 'ends/', 'x.lock'])(
    'rejects branch %j',
    (pushToBranch) => {
      expect(() => parseInputs({ ...raw, pushToBranch }, 2026)).toThrow(/Invalid push_to_branch/);
    },
  );

  it('needs a branch to update the README', () => {
    expect(() => parseInputs({ ...raw, pushToBranch: '', updateReadme: true }, 2026)).toThrow(
      /update_readme .* needs push_to_branch/,
    );
  });
});

describe('statue input', () => {
  it('is optional and validated', () => {
    expect(parseInputs(raw, 2026).statue).toBeNull();
    expect(parseInputs({ ...raw, statue: ' sphere-01 ' }, 2026).statue).toBe('sphere-01');
    expect(() => parseInputs({ ...raw, statue: '../x' }, 2026)).toThrow(/Invalid statue/);
  });
});
