import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { loadPackCredits } from '../lib/credits';

const REPO_PACKS = join(import.meta.dirname, '..', '..', '..', 'packs');

describe('loadPackCredits', () => {
  it('lists every statue of every committed pack, with its license', () => {
    const packs = loadPackCredits(REPO_PACKS);
    expect(packs.map((pack) => pack.id)).toEqual(['geo-placeholder', 'photoreal-marble']);
    expect(packs[1]?.statues).toContainEqual(
      expect.objectContaining({
        id: 'laocoon-01',
        name: 'Laocoön',
        license: 'CC0-1.0',
        family: 'bust-forward',
      }),
    );
  });

  it('skips directories without a manifest', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'carved-credits-'));
    try {
      await mkdir(join(dir, 'empty-pack'));
      await writeFile(join(dir, 'README.txt'), 'not a pack');
      expect(loadPackCredits(dir)).toEqual([]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
