import { describe, expect, it } from 'vitest';

import {
  allFramePaths,
  frameMimeType,
  isSharedStage,
  parseManifest,
  resolveFramePath,
} from '../src';

const manifest = parseManifest({
  id: 'test-pack',
  version: '1.0.0',
  stages: 10,
  frameSize: [100, 100],
  themes: ['light', 'dark'],
  families: [
    {
      id: 'busts',
      branchAt: 0.3,
      sharedFrames: 'shared/{theme}/{stage}.png',
      statues: [
        {
          id: 'stoic-01',
          name: 'The Stoic',
          frames: 'statues/stoic-01/{theme}/{stage}.png',
          finishes: ['rough', 'polished'],
          credit: { source: 'Adrian test', license: 'CC0-1.0', url: 'https://example.com' },
        },
      ],
    },
  ],
});

const request = {
  familyId: 'busts',
  statueId: 'stoic-01',
  theme: 'light',
  finish: 'rough',
} as const;

describe('resolveFramePath', () => {
  it('uses shared frames below branchAt × stages', () => {
    expect(resolveFramePath(manifest, { ...request, stage: 2 })).toBe('shared/light/2.png');
    expect(resolveFramePath(manifest, { ...request, stage: 3 })).toBe(
      'statues/stoic-01/light/3.png',
    );
  });

  it('names final-stage frames by finish', () => {
    expect(resolveFramePath(manifest, { ...request, stage: 9, finish: 'polished' })).toBe(
      'statues/stoic-01/light/9-polished.png',
    );
  });

  it('falls back to the last listed finish when a finish is missing', () => {
    expect(resolveFramePath(manifest, { ...request, stage: 9, finish: 'worked' })).toBe(
      'statues/stoic-01/light/9-polished.png',
    );
  });

  it.each([
    [{ stage: 10 }, /outside 0–9/],
    [{ stage: 1.5 }, /outside/],
    [{ stage: 1, theme: 'sepia' }, /no "sepia" theme/],
    [{ stage: 1, familyId: 'reliefs' }, /no family "reliefs"/],
    [{ stage: 5, statueId: 'poet-02' }, /no statue "poet-02"/],
  ])('rejects %j', (override, message) => {
    expect(() => resolveFramePath(manifest, { ...request, ...override })).toThrow(message);
  });
});

describe('isSharedStage', () => {
  it('splits at branchAt × stages', () => {
    const family = manifest.families[0]!;
    expect(isSharedStage(manifest, family, 2)).toBe(true);
    expect(isSharedStage(manifest, family, 3)).toBe(false);
  });
});

describe('allFramePaths', () => {
  it('lists every frame the pack must contain', () => {
    const paths = allFramePaths(manifest);
    // 3 shared + 6 statue stages + 2 finishes, for each of 2 themes.
    expect(paths).toHaveLength(2 * (3 + 6 + 2));
    expect(paths).toContain('statues/stoic-01/dark/9-rough.png');
  });
});

describe('frameMimeType', () => {
  it('maps known extensions', () => {
    expect(frameMimeType('a/b.webp')).toBe('image/webp');
    expect(frameMimeType('a/B.JPG')).toBe('image/jpeg');
  });

  it('rejects unknown formats', () => {
    expect(() => frameMimeType('a/b.gif')).toThrow(/Unsupported frame format/);
  });
});
