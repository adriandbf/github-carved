import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { fetchContributionHistory, RULES_V1, type FetchLike, type IsoDate } from '@carved/core';
import { progressPercent, renderCarving, type CarvingSummary } from '@carved/render';
import { loadManifest, ManifestError, type PackFileLoader } from '@carved/style-packs';

import { InputError, type ActionConfig } from './inputs';

export interface RunDependencies {
  readonly fetch: FetchLike;
  /** Directory holding one sub-directory per style pack. */
  readonly packsDir: string;
  /** Where relative output paths are written, normally the workspace. */
  readonly workingDir: string;
  readonly today: IsoDate;
  readonly log: (message: string) => void;
}

export interface WrittenOutput {
  readonly path: string;
  readonly bytes: number;
  readonly summary: CarvingSummary;
}

/** Fetches contributions once and writes every requested SVG. */
export async function run(config: ActionConfig, deps: RunDependencies): Promise<WrittenOutput[]> {
  const loadFile = await packLoader(deps.packsDir, config.stylePack);
  const manifest = await loadManifest(loadFile);
  deps.log(`Using style pack ${manifest.id}@${manifest.version}.`);

  const history = await fetchContributionHistory({
    login: config.userName,
    year: config.year,
    token: config.token,
    fetch: deps.fetch,
  });

  const written: WrittenOutput[] = [];
  for (const output of config.outputs) {
    const { svg, summary } = await renderCarving({
      history,
      year: config.year,
      asOf: deps.today,
      mode: output.mode ?? config.mode,
      theme: output.theme,
      caption: config.caption,
      manifest,
      loadFile,
      rules: RULES_V1,
    });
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
