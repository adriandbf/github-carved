import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { fetchContributionHistory, RULES_V1, type FetchLike, type IsoDate } from '@carved/core';
import {
  planCarving,
  progressPercent,
  renderPlan,
  type CarvingPlan,
  type CarvingSummary,
} from '@carved/render';
import {
  loadManifest,
  ManifestError,
  resolveFramePath,
  type PackFileLoader,
  type StyleManifest,
} from '@carved/style-packs';

import { InputError, type ActionConfig } from './inputs';
import { loadReleaseFrames, type ReleaseFrameSource } from './release-frames';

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
}

export interface WrittenOutput {
  readonly path: string;
  readonly bytes: number;
  readonly summary: CarvingSummary;
}

/** Fetches contributions once and writes every requested SVG. */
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

  const planned = [];
  for (const output of config.outputs) {
    const { plan, summary } = await planCarving({
      history,
      year: config.year,
      asOf: deps.today,
      mode: output.mode ?? config.mode,
      theme: output.theme,
      caption: config.caption,
      manifest,
      rules: RULES_V1,
    });
    planned.push({ output, plan, summary });
  }

  const loadFile = (await hasBundledFrames(manifest, checkoutLoader))
    ? checkoutLoader
    : await loadReleaseFrames(
        manifest,
        planned.flatMap(({ plan }) => planFramePaths(plan)),
        { ...deps.releases, token: config.token },
        deps.log,
      );

  const written: WrittenOutput[] = [];
  for (const { output, plan, summary } of planned) {
    const svg = await renderPlan(plan, loadFile);
    const target = join(deps.workingDir, output.path);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, svg);
    const bytes = new TextEncoder().encode(svg).length;
    deps.log(
      `Wrote ${output.path} (${Math.round(bytes / 1024)} KB): ${summary.mode}, stage ${summary.stage}, ` +
        `${progressPercent(summary.progress)}% carved${summary.statueName ? `, ${summary.statueName}` : ''}.`,
    );
    written.push({ path: output.path, bytes, summary });
  }
  return written;
}

function planFramePaths(plan: CarvingPlan): string[] {
  return plan.frames.flatMap((frames) =>
    frames.previousPath === null ? [frames.currentPath] : [frames.previousPath, frames.currentPath],
  );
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
