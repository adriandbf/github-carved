import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

import { fetchContributionHistory, RULES_V1, type FetchLike, type IsoDate } from '@carved/core';
import {
  planStatue,
  planWrapped,
  progressPercent,
  renderStatuePlan,
  revealFramePaths,
  type CarvingSummary,
  type StatuePlan,
  type ThemeName,
  type WrappedResult,
} from '@carved/render';
import {
  loadManifest,
  ManifestError,
  resolveFramePath,
  type PackFileLoader,
  type StyleManifest,
} from '@carved/style-packs';

import { InputError, type ActionConfig, type OutputTarget } from './inputs';
import {
  renderRevealVideo,
  renderShareImage,
  requireFfmpeg,
  type CommandRunner,
  type MediaFrame,
} from './media';
import { branchPaths, publishToBranch } from './publish';
import { readmeSection, updateReadme } from './readme';
import { loadReleaseFrames, type ReleaseFrameSource } from './release-frames';
import type { RepoApi } from './repo-api';

export interface RunDependencies {
  readonly fetch: FetchLike;
  /** Directory holding one sub-directory per style pack. */
  readonly packsDir: string;
  /** Where relative output paths are written, normally the workspace. */
  readonly workingDir: string;
  readonly today: IsoDate;
  readonly log: (message: string) => void;
  /** Where frames of packs that aren't bundled in the checkout come from. */
  readonly releases: Omit<ReleaseFrameSource, 'token'>;
  /** Runs ffmpeg for .png/.gif/.mp4 outputs. */
  readonly runCommand: CommandRunner;
  /** Scratch space for ffmpeg inputs. */
  readonly tempDir: string;
  /** The workflow's repository, for push_to_branch and update_readme; null outside Actions. */
  readonly repo: RepoApi | null;
}

type PlannedOutput =
  | {
      readonly output: OutputTarget;
      readonly kind: 'svg';
      readonly plan: StatuePlan;
      readonly summary: CarvingSummary;
    }
  | {
      readonly output: OutputTarget;
      readonly kind: 'png' | 'gif' | 'mp4';
      readonly wrapped: WrappedResult;
      /** The final stage for a share image; every stage for a reveal. */
      readonly framePaths: readonly string[];
    };

export interface WrittenOutput {
  readonly path: string;
  readonly bytes: number;
  readonly summary: CarvingSummary;
}

/** Fetches contributions once and writes every requested SVG, image and video. */
export async function run(config: ActionConfig, deps: RunDependencies): Promise<WrittenOutput[]> {
  const checkoutLoader = await packLoader(deps.packsDir, config.stylePack);
  const manifest = await loadManifest(checkoutLoader);
  deps.log(`Using style pack ${manifest.id}@${manifest.version}.`);

  const history = await fetchContributionHistory({
    login: config.userName,
    year: config.year,
    token: config.token,
    fetch: deps.fetch,
  });

  const planned: PlannedOutput[] = [];
  for (const output of config.outputs) {
    const request = {
      history,
      year: config.year,
      asOf: deps.today,
      mode: output.mode ?? config.mode,
      theme: output.theme,
      caption: config.caption,
      manifest,
      rules: RULES_V1,
      statue: config.statue,
    };
    if (output.kind === 'svg') {
      planned.push({ output, kind: 'svg', ...(await planStatue(request)) });
      continue;
    }
    // Raster outputs are always the year-end reveal, in a single theme.
    const theme = output.theme as ThemeName;
    const wrapped = await planWrapped({ ...request, mode: 'wrapped', theme });
    const reveal = revealFramePaths(manifest, wrapped.summary.statueId, theme, wrapped.finish);
    planned.push({
      output,
      kind: output.kind,
      wrapped,
      framePaths: output.kind === 'png' ? reveal.slice(-1) : reveal,
    });
  }
  if (planned.some((entry) => entry.kind !== 'svg'))
    await requireFfmpeg(deps.runCommand, deps.tempDir);

  const loadFile = (await hasBundledFrames(manifest, checkoutLoader))
    ? checkoutLoader
    : await loadReleaseFrames(
        manifest,
        planned.flatMap(plannedFramePaths),
        { ...deps.releases, token: config.token },
        deps.log,
      );

  const written: WrittenOutput[] = [];
  for (const entry of planned) {
    const target = resolve(deps.workingDir, entry.output.path);
    await mkdir(dirname(target), { recursive: true });
    let summary: CarvingSummary;
    let description: string;
    if (entry.kind === 'svg') {
      await writeFile(target, await renderStatuePlan(entry.plan, loadFile));
      summary = entry.summary;
      description =
        `${summary.mode}, stage ${summary.stage}, ${progressPercent(summary.progress)}% carved` +
        (summary.statueName ? `, ${summary.statueName}` : '');
    } else {
      const frames = await Promise.all(entry.framePaths.map((path) => mediaFrame(path, loadFile)));
      await writeMedia(entry, frames, target, config, deps);
      summary = entry.wrapped.summary;
      description = `Wrapped ${entry.kind === 'png' ? 'share image' : 'reveal'}, ${entry.wrapped.statueName}, ${entry.wrapped.finish} finish`;
    }
    const { size: bytes } = await stat(target);
    deps.log(`Wrote ${entry.output.path} (${Math.round(bytes / 1024)} KB): ${description}.`);
    written.push({ path: entry.output.path, bytes, summary });
  }
  await publish(config, deps);
  return written;
}

/** Pushes the outputs to the configured branch and, if asked, updates the README section. */
async function publish(config: ActionConfig, deps: RunDependencies): Promise<void> {
  const branch = config.pushToBranch;
  if (branch === null) return;
  const repo = deps.repo;
  if (!repo) {
    throw new InputError(
      'push_to_branch only works inside GitHub Actions (GITHUB_REPOSITORY is not set). ' +
        'Set push_to_branch to an empty string to only write the files.',
    );
  }
  const paths = branchPaths(config.outputs.map((output) => output.path));
  const files = await Promise.all(
    config.outputs.map(async (output) => ({
      path: paths.get(output.path) ?? output.path,
      content: new Uint8Array(await readFile(resolve(deps.workingDir, output.path))),
    })),
  );
  const { commit } = await publishToBranch({
    api: repo,
    branch,
    files,
    message: 'chore: update GitHub Carved images',
  });
  deps.log(
    commit
      ? `Published ${files.length} file(s) to ${branch} (${commit.slice(0, 7)}).`
      : `${branch} already has these images; nothing to publish.`,
  );
  if (!config.updateReadme) return;

  const url = (output: OutputTarget | undefined) =>
    output
      ? `https://raw.githubusercontent.com/${repo.repository}/${branch}/${paths.get(output.path) ?? output.path}`
      : null;
  const svgs = config.outputs.filter((output) => output.kind === 'svg');
  const section = readmeSection({
    light: url(svgs.find((output) => output.theme === 'light')),
    dark: url(svgs.find((output) => output.theme === 'dark')),
    any: url(svgs[0]),
  });
  const changed = await updateReadme(repo, section);
  deps.log(
    changed ? 'Updated the README image section.' : 'The README image section is up to date.',
  );
}

async function writeMedia(
  entry: Extract<PlannedOutput, { kind: 'png' | 'gif' | 'mp4' }>,
  frames: readonly MediaFrame[],
  target: string,
  config: ActionConfig,
  deps: RunDependencies,
): Promise<void> {
  if (entry.kind !== 'png') {
    await renderRevealVideo({
      frames,
      kind: entry.kind,
      outPath: target,
      tempDir: deps.tempDir,
      run: deps.runCommand,
    });
    return;
  }
  const finalFrame = frames.at(-1);
  if (!finalFrame) throw new InputError('The style pack has no frames.');
  await renderShareImage({
    frame: finalFrame,
    theme: entry.output.theme as ThemeName,
    heading: `${config.userName}'s ${config.year}`,
    caption: entry.wrapped.plan.caption,
    cards: entry.wrapped.plan.cards,
    outPath: target,
    tempDir: deps.tempDir,
    run: deps.runCommand,
  });
}

async function mediaFrame(path: string, loadFile: PackFileLoader): Promise<MediaFrame> {
  return { bytes: await loadFile(path), extension: path.slice(path.lastIndexOf('.') + 1) };
}

function plannedFramePaths(entry: PlannedOutput): readonly string[] {
  if (entry.kind !== 'svg') return entry.framePaths;
  const { plan } = entry;
  if (plan.kind === 'wrapped') return plan.frames.flatMap((frames) => frames.stagePaths);
  const paths = plan.frames.flatMap((frames) => [
    ...(frames.previousPath === null ? [] : [frames.previousPath]),
    frames.currentPath,
    ...(frames.sway?.paths ?? []),
  ]);
  return [...new Set(paths)];
}

/**
 * Small packs ship in the checkout. Large packs commit only their manifest and are
 * downloaded from their release, so a pack without its first frame is a hosted one.
 */
async function hasBundledFrames(
  manifest: StyleManifest,
  loadFile: PackFileLoader,
): Promise<boolean> {
  const family = manifest.families[0];
  const statue = family?.statues[0];
  if (!family || !statue) return true;
  const firstFrame = resolveFramePath(manifest, {
    familyId: family.id,
    statueId: statue.id,
    theme: manifest.themes[0] ?? '',
    stage: 0,
    finish: 'rough',
  });
  try {
    await loadFile(firstFrame);
    return true;
  } catch (error) {
    if (error instanceof ManifestError) return false;
    throw error;
  }
}

async function packLoader(packsDir: string, stylePack: string): Promise<PackFileLoader> {
  const available = (await readdir(packsDir, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
  if (!available.includes(stylePack)) {
    throw new InputError(`Unknown style_pack "${stylePack}". Available: ${available.join(', ')}.`);
  }
  const root = join(packsDir, stylePack);
  return async (path) => {
    try {
      return new Uint8Array(await readFile(join(root, path)));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        throw new ManifestError(
          `Style pack "${stylePack}" is missing the file "${path}". Please report this.`,
          {
            cause: error,
          },
        );
      }
      throw error;
    }
  };
}
