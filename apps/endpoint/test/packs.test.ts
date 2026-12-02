import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

import type { AssetsFetcher } from '../src/bindings';
import { ASSETS_PACK_PREFIX, assetsPackSource, r2PackSource } from '../src/packs';
import { diskBucket, PACKS_DIR } from './fakes';

/** Serves `/_packs/<pack>/<path>` from the packs directory, like the static assets binding. */
function diskAssets() {
  const fetch = vi.fn(async (request: Request) => {
    const { pathname } = new URL(request.url);
    if (!pathname.startsWith(ASSETS_PACK_PREFIX)) return new Response('not found', { status: 404 });
    try {
      return new Response(
        await readFile(join(PACKS_DIR, pathname.slice(ASSETS_PACK_PREFIX.length))),
      );
    } catch {
      return new Response('not found', { status: 404 });
    }
  });
  const assets: AssetsFetcher = { fetch };
  return { assets, fetch };
}

describe.each([
  ['R2', () => r2PackSource(diskBucket, 'geo-placeholder')],
  ['static assets', () => assetsPackSource(diskAssets().assets, 'geo-placeholder')],
])('pack source from %s', (where, makeSource) => {
  it('loads and validates the manifest', async () => {
    expect((await makeSource().manifest()).id).toBe('geo-placeholder');
  });

  it('reads frames', async () => {
    const bytes = await makeSource().loadFile('statues/sphere-01/light/35-polished.png');
    expect([...bytes.subarray(1, 4)]).toEqual([0x50, 0x4e, 0x47]);
  });

  it('reports a missing file clearly', async () => {
    await expect(makeSource().loadFile('statues/missing.png')).rejects.toThrow(
      new RegExp(`missing "statues/missing.png" in ${where === 'R2' ? 'R2' : 'the Worker assets'}`),
    );
  });
});

describe('assetsPackSource', () => {
  it('reads each file from the assets once, then from memory', async () => {
    const { assets, fetch } = diskAssets();
    const source = assetsPackSource(assets, 'geo-placeholder');
    await source.loadFile('manifest.json');
    await source.loadFile('manifest.json');
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0]![0].url).toBe(
      'https://assets.invalid/_packs/geo-placeholder/manifest.json',
    );
  });

  it('surfaces asset errors other than 404', async () => {
    const failing: AssetsFetcher = {
      fetch: () => Promise.resolve(new Response('', { status: 500 })),
    };
    await expect(
      assetsPackSource(failing, 'geo-placeholder').loadFile('manifest.json'),
    ).rejects.toThrow(/HTTP 500/);
  });
});
