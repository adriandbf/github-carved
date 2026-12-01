import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { allFramePaths, MANIFEST_FILE, parseManifest } from '../src';

const PACKS_DIR = join(import.meta.dirname, '..', '..', '..', 'packs');
const MAX_FRAME_BYTES = 150 * 1024;
const packs = readdirSync(PACKS_DIR).filter((name) =>
  existsSync(join(PACKS_DIR, name, MANIFEST_FILE)),
);

describe.each(packs)('pack %s', (pack) => {
  const manifest = parseManifest(
    JSON.parse(readFileSync(join(PACKS_DIR, pack, MANIFEST_FILE), 'utf8')),
  );
  const paths = allFramePaths(manifest);
  const present = paths.filter((path) => existsSync(join(PACKS_DIR, pack, path)));

  it('has a valid manifest whose id matches its directory', () => {
    expect(manifest.id).toBe(pack);
  });

  // Large packs are hosted as release assets, so frames may be absent from a checkout;
  // when any are present, all of them must be, within the size budget.
  it.runIf(present.length > 0)('contains every frame within the size budget', () => {
    expect(paths.filter((path) => !present.includes(path))).toEqual([]);
    for (const path of present) {
      expect(statSync(join(PACKS_DIR, pack, path)).size, path).toBeLessThanOrEqual(MAX_FRAME_BYTES);
    }
  });
});
