import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { renderRevealVideo, renderShareImage, runCommand, type MediaFrame } from '../src/media';

const PACK_DIR = join(import.meta.dirname, '..', '..', '..', 'packs', 'geo-placeholder');
const hasFfmpeg = (() => {
  try {
    execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();
let dir: string;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'carved-media-test-'));
});
afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

const frame = async (path: string): Promise<MediaFrame> => ({
  bytes: new Uint8Array(await readFile(join(PACK_DIR, path))),
  extension: 'png',
});

// These run the real ffmpeg when it is installed (it isn't required to run the test suite).
describe.runIf(hasFfmpeg)('with the real ffmpeg', () => {
  it('writes a 1200×630 PNG share image', async () => {
    const outPath = join(dir, 'share.png');
    await renderShareImage({
      frame: await frame('statues/sphere-01/light/35-polished.png'),
      theme: 'light',
      heading: "Adrian's 2026",
      caption: '2026 · The Sphere · polished finish',
      cards: [
        {
          label: 'Contributions',
          value: '1,234',
          detail: "Adrian's busiest year: 50% more, it's true",
        },
      ],
      outPath,
      tempDir: dir,
      run: runCommand,
    });
    const png = await readFile(outPath);
    expect([...png.subarray(1, 4)].map((byte) => String.fromCharCode(byte)).join('')).toBe('PNG');
    expect(png.readUInt32BE(16)).toBe(1200);
    expect(png.readUInt32BE(20)).toBe(630);
  });

  it.each(['gif', 'mp4'] as const)('writes a %s reveal', async (kind) => {
    const frames = await Promise.all(
      [
        'families/blockform/shared/light/0.png',
        'families/blockform/shared/light/10.png',
        'statues/sphere-01/light/35-rough.png',
      ].map(frame),
    );
    const outPath = join(dir, `reveal.${kind}`);
    await renderRevealVideo({ frames, kind, outPath, tempDir: dir, run: runCommand });
    const bytes = await readFile(outPath);
    if (kind === 'gif') expect(bytes.subarray(0, 6).toString()).toBe('GIF89a');
    else expect(bytes.subarray(4, 8).toString()).toBe('ftyp');
  });
});

describe('renderRevealVideo', () => {
  it('rejects mixed image formats', async () => {
    await expect(
      renderRevealVideo({
        frames: [
          { bytes: Uint8Array.of(1), extension: 'png' },
          { bytes: Uint8Array.of(1), extension: 'webp' },
        ],
        kind: 'gif',
        outPath: join(dir, 'x.gif'),
        tempDir: dir,
        run: runCommand,
      }),
    ).rejects.toThrow(/same image format/);
  });
});
