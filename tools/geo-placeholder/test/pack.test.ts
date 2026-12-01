import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';

import { allFramePaths, MANIFEST_FILE, parseManifest } from '@carved/style-packs';

import { encodePng } from '../src/png';

const PACK_DIR = join(import.meta.dirname, '..', '..', '..', 'packs', 'geo-placeholder');
const MAX_FRAME_BYTES = 150 * 1024;

describe('encodePng', () => {
  it('writes a valid RGB PNG whose pixels round-trip', () => {
    const rgb = Uint8Array.from({ length: 2 * 2 * 3 }, (_, index) => index * 20);
    const png = encodePng(2, 2, rgb);
    expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const idatLength = new DataView(png.buffer).getUint32(33);
    const filtered = inflateSync(png.subarray(41, 41 + idatLength));
    // Undo the Sub filter on each 2-pixel row.
    const decoded: number[] = [];
    for (let row = 0; row < 2; row++) {
      const line = [...filtered.subarray(row * 7 + 1, row * 7 + 7)];
      for (let x = 3; x < line.length; x++) line[x] = (line[x]! + line[x - 3]!) & 0xff;
      decoded.push(...line);
    }
    expect(decoded).toEqual([...rgb]);
  });

  it('rejects data of the wrong size', () => {
    expect(() => encodePng(2, 2, new Uint8Array(5))).toThrow(/Expected 12 bytes/);
  });
});

describe('committed geo-placeholder pack', () => {
  const manifest = parseManifest(JSON.parse(readFileSync(join(PACK_DIR, MANIFEST_FILE), 'utf8')));

  it('has 2 statues sharing one rough-out', () => {
    expect(manifest.families).toHaveLength(1);
    expect(manifest.families[0]?.statues.map((statue) => statue.id)).toEqual([
      'sphere-01',
      'spire-01',
    ]);
  });

  it('contains every frame the manifest refers to, within the size budget', () => {
    for (const path of allFramePaths(manifest)) {
      const file = join(PACK_DIR, path);
      expect(existsSync(file), path).toBe(true);
      expect(readFileSync(file).length, path).toBeLessThan(MAX_FRAME_BYTES);
    }
  });
});
