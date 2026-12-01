import { describe, expect, it } from 'vitest';

import { ManifestError, parseManifest } from '../src';

const validManifest = () => ({
  id: 'photoreal-marble',
  version: '1.0.0',
  stages: 36,
  frameSize: [600, 600],
  themes: ['light', 'dark'],
  families: [
    {
      id: 'bust-forward',
      sharedFrames: 'families/bust-forward/shared/{theme}/{stage}.webp',
      statues: [
        {
          id: 'stoic-01',
          name: 'The Stoic',
          frames: 'statues/stoic-01/{theme}/{stage}.webp',
          finishes: ['rough', 'worked', 'polished'],
          credit: { source: 'Adrian test scan', license: 'CC0', url: 'https://example.com/stoic' },
        },
      ],
    },
  ],
});

describe('parseManifest', () => {
  it('accepts the documented manifest and defaults branchAt to 0.3', () => {
    const manifest = parseManifest(validManifest());
    expect(manifest.families[0]?.branchAt).toBe(0.3);
  });

  it('rejects frame templates without placeholders', () => {
    const input = validManifest();
    input.families[0]!.sharedFrames = 'families/shared.webp';
    expect(() => parseManifest(input)).toThrow(/families\.0\.sharedFrames: must contain \{theme\}/);
  });

  it('rejects duplicate statue ids', () => {
    const input = validManifest();
    input.families[0]!.statues.push({ ...input.families[0]!.statues[0]! });
    expect(() => parseManifest(input)).toThrow(/duplicate statue id "stoic-01"/);
  });

  it('rejects a missing license credit', () => {
    const input = validManifest();
    input.families[0]!.statues[0]!.credit.license = '';
    expect(() => parseManifest(input)).toThrow(ManifestError);
  });

  it('rejects fewer than two stages', () => {
    expect(() => parseManifest({ ...validManifest(), stages: 1 })).toThrow(/stages/);
  });
});

describe('branch point validation', () => {
  it('rejects a branch point after the final stage', () => {
    expect(() =>
      parseManifest({
        ...validManifest(),
        stages: 2,
        families: [{ ...validManifest().families[0]!, branchAt: 0.9 }],
      }),
    ).toThrow(/branches after the final stage/);
  });
});
