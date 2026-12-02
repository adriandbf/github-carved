import { spawn } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { THEME_COLORS, type StatCard, type ThemeName } from '@carved/render';

/** Runs a program without a shell; arguments are never interpreted. */
export type CommandRunner = (
  command: string,
  args: readonly string[],
  options: { cwd: string },
) => Promise<{ code: number; stdout: string; stderr: string }>;

/** A Wrapped extra (.png/.gif/.mp4) could not be produced; the message says how to fix it. */
export class MediaError extends Error {
  override readonly name = 'MediaError';
}

export interface MediaFrame {
  readonly bytes: Uint8Array;
  /** File extension without the dot, e.g. "webp". */
  readonly extension: string;
}

const COMMAND_NOT_FOUND = 127;
const FFMPEG_QUIET = ['-hide_banner', '-loglevel', 'error', '-y'];
/** Stages per second in the reveal; frames are blended in between for a smooth carve. */
const STAGES_PER_SECOND = '5';
const HOLD_FINAL_SECONDS = 2;
const MP4_FPS = 25;
// Tuned on the photoreal pack: 2.5 MB at 360 px/12 fps/128 colours, 1.4 MB with these.
const GIF_FPS = 10;
const GIF_WIDTH = 320;
const GIF_COLOURS = 64;
const SHARE_WIDTH = 1200;
const SHARE_HEIGHT = 630;
const SHARE_IMAGE_SIZE = 560;
const SHARE_MARGIN = 35;
const SHARE_TEXT_X = 640;
const SHARE_CARD_WIDTH = 520;
const SHARE_CARD_HEIGHT = 95;
const SHARE_CARD_GAP = 10;
const SHARE_FIRST_CARD_Y = 160;
/** Font paths go into an ffmpeg filter graph, so only plain paths are used as-is. */
const SAFE_FONT_PATH = /^[A-Za-z0-9/._-]+$/;

export const runCommand: CommandRunner = (command, args, options) =>
  new Promise((resolve) => {
    const child = spawn(command, args, { cwd: options.cwd, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk: Buffer) => (stdout += chunk.toString()));
    child.stderr.on('data', (chunk: Buffer) => (stderr += chunk.toString()));
    child.on('error', (error: NodeJS.ErrnoException) =>
      resolve({
        code: error.code === 'ENOENT' ? COMMAND_NOT_FOUND : 1,
        stdout,
        stderr: error.message,
      }),
    );
    child.on('close', (code) => resolve({ code: code ?? 1, stdout, stderr }));
  });

export async function requireFfmpeg(run: CommandRunner, cwd: string): Promise<void> {
  const { code } = await run('ffmpeg', ['-version'], { cwd });
  if (code !== 0) {
    throw new MediaError(
      'ffmpeg is needed for .png, .gif and .mp4 outputs. Add a step before this one: ' +
        'run: sudo apt-get update && sudo apt-get install -y ffmpeg',
    );
  }
}

async function ffmpeg(
  run: CommandRunner,
  args: string[],
  cwd: string,
  what: string,
): Promise<void> {
  const { code, stderr } = await run('ffmpeg', [...FFMPEG_QUIET, ...args], { cwd });
  if (code !== 0)
    throw new MediaError(`ffmpeg could not make the ${what}: ${stderr.trim().slice(-500)}`);
}

async function withScratchDir<T>(parent: string, use: (dir: string) => Promise<T>): Promise<T> {
  const dir = await mkdtemp(join(parent, 'carved-media-'));
  try {
    return await use(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** The stage-by-stage carve as an MP4 or looping GIF, holding on the finished statue. */
export async function renderRevealVideo(options: {
  readonly frames: readonly MediaFrame[];
  readonly kind: 'gif' | 'mp4';
  readonly outPath: string;
  readonly tempDir: string;
  readonly run: CommandRunner;
}): Promise<void> {
  const extension = options.frames[0]?.extension;
  if (!extension || options.frames.some((frame) => frame.extension !== extension)) {
    throw new MediaError('The reveal needs at least one frame, all in the same image format.');
  }
  await withScratchDir(options.tempDir, async (dir) => {
    for (const [index, frame] of options.frames.entries()) {
      await writeFile(
        join(dir, `stage-${String(index).padStart(3, '0')}.${extension}`),
        frame.bytes,
      );
    }
    const input = ['-framerate', STAGES_PER_SECOND, '-i', `stage-%03d.${extension}`];
    const hold = `tpad=stop_mode=clone:stop_duration=${HOLD_FINAL_SECONDS}`;
    const args =
      options.kind === 'mp4'
        ? [
            ...input,
            '-vf',
            `${hold},framerate=fps=${MP4_FPS},scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p`,
            '-c:v',
            'libx264',
            '-crf',
            '22',
            '-preset',
            'medium',
            '-movflags',
            '+faststart',
            options.outPath,
          ]
        : [
            ...input,
            '-filter_complex',
            `${hold},framerate=fps=${GIF_FPS},scale=${GIF_WIDTH}:-1:flags=lanczos,split[a][b];` +
              `[a]palettegen=max_colors=${GIF_COLOURS}:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle`,
            '-loop',
            '0',
            options.outPath,
          ];
    await ffmpeg(options.run, args, dir, `reveal ${options.kind}`);
  });
}

/** A 1200×630 image for social cards: the finished statue beside the year's stats. */
export async function renderShareImage(options: {
  readonly frame: MediaFrame;
  readonly theme: ThemeName;
  readonly heading: string;
  readonly caption: string;
  readonly cards: readonly StatCard[];
  readonly outPath: string;
  readonly tempDir: string;
  readonly run: CommandRunner;
}): Promise<void> {
  const colours = THEME_COLORS[options.theme];
  const hex = (colour: string) => `0x${colour.slice(1)}`;
  await withScratchDir(options.tempDir, async (dir) => {
    const bold = await fontOption(options.run, dir, 'sans-serif:weight=bold');
    const regular = await fontOption(options.run, dir, 'sans-serif');
    let textIndex = 0;
    // Text goes through files, so nothing in it needs escaping for the filter graph.
    const text = async (
      value: string,
      x: number,
      y: number,
      size: number,
      colour: string,
      font: string,
    ) => {
      const file = `text-${textIndex++}.txt`;
      await writeFile(join(dir, file), value);
      return `drawtext=textfile=${file}:x=${x}:y=${y}:fontsize=${size}:fontcolor=${hex(colour)}:${font}`;
    };

    const filters = [
      `[1:v]scale=${SHARE_IMAGE_SIZE}:${SHARE_IMAGE_SIZE}[statue];[0:v][statue]overlay=${SHARE_MARGIN}:${SHARE_MARGIN}`,
      await text(options.heading, SHARE_TEXT_X, 45, 44, colours.cardValue, bold),
      await text(options.caption, SHARE_TEXT_X, 105, 22, colours.cardLabel, regular),
    ];
    for (const [index, card] of options.cards.entries()) {
      const y = SHARE_FIRST_CARD_Y + index * (SHARE_CARD_HEIGHT + SHARE_CARD_GAP);
      filters.push(
        `drawbox=x=${SHARE_TEXT_X}:y=${y}:w=${SHARE_CARD_WIDTH}:h=${SHARE_CARD_HEIGHT}:color=${hex(colours.card)}@1:t=fill`,
        await text(
          card.label.toUpperCase(),
          SHARE_TEXT_X + 18,
          y + 12,
          14,
          colours.cardLabel,
          bold,
        ),
        await text(card.value, SHARE_TEXT_X + 18, y + 34, 30, colours.cardValue, bold),
        await text(card.detail, SHARE_TEXT_X + 18, y + 72, 15, colours.cardLabel, regular),
      );
    }
    const frameFile = `statue.${options.frame.extension}`;
    await writeFile(join(dir, frameFile), options.frame.bytes);
    await ffmpeg(
      options.run,
      [
        '-f',
        'lavfi',
        '-i',
        `color=c=${hex(colours.background)}:s=${SHARE_WIDTH}x${SHARE_HEIGHT}:d=1`,
        '-i',
        frameFile,
        '-filter_complex',
        filters.join(','),
        '-frames:v',
        '1',
        '-update',
        '1',
        options.outPath,
      ],
      dir,
      'share image',
    );
  });
}

/** Picks a font file via fontconfig, falling back to the default family by name. */
async function fontOption(run: CommandRunner, cwd: string, pattern: string): Promise<string> {
  const { code, stdout } = await run('fc-match', ['-f', '%{file}', pattern], { cwd });
  const file = stdout.trim();
  return code === 0 && SAFE_FONT_PATH.test(file) ? `fontfile=${file}` : 'font=Sans';
}
