import { describe, expect, it } from 'vitest';

import { parseManifest, renderCredits } from '../src';

const manifest = (id: string, statues: { name: string; source: string; license: string }[]) =>
  parseManifest({
    id,
    version: '1.0.0',
    stages: 4,
    frameSize: [10, 10],
    themes: ['light'],
    families: [
      {
        id: 'busts',
        sharedFrames: 's/{theme}/{stage}.png',
        statues: statues.map((statue, index) => ({
          id: `statue-${index}`,
          name: statue.name,
          frames: `statues/${index}/{theme}/{stage}.png`,
          finishes: ['rough'],
          credit: {
            source: statue.source,
            license: statue.license,
            url: 'https://example.com/scan',
          },
        })),
      },
    ],
  });

describe('renderCredits', () => {
  it('lists every statue per pack, sorted by pack id', () => {
    const credits = renderCredits([
      manifest('zeta-pack', [
        { name: 'The Stoic', source: 'Adrian test scan', license: 'CC0-1.0' },
      ]),
      manifest('alpha-pack', [{ name: 'The Poet', source: 'Museum | cast', license: 'CC-BY-4.0' }]),
    ]);
    expect(credits.indexOf('## alpha-pack 1.0.0')).toBeLessThan(
      credits.indexOf('## zeta-pack 1.0.0'),
    );
    expect(credits).toContain(
      '| The Poet | busts | [Museum \\| cast](https://example.com/scan) | CC-BY-4.0 |',
    );
    expect(credits).toContain(
      '| The Stoic | busts | [Adrian test scan](https://example.com/scan) | CC0-1.0 |',
    );
    expect(credits.endsWith('\n')).toBe(true);
  });

  it('still renders a header with no packs', () => {
    expect(renderCredits([])).toMatch(/^# Credits\n/);
  });
});
