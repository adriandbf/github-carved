import { ManifestError, type FinishLevel, type StyleManifest } from './manifest';
export type StyleFamily = StyleManifest['families'][number];
export type StyleStatue = StyleFamily['statues'][number];

/** Reads one file from a style pack, by its path relative to the pack root. */
export type PackFileLoader = (path: string) => Promise<Uint8Array>;

export interface FrameRequest {
  readonly familyId: string;
  readonly statueId: string;
  readonly theme: string;
  readonly stage: number;
  /** Which finish to use, where the pack has finish levels for this stage. */
  readonly finish: FinishLevel;
  /** Yaw angle in degrees, one of the manifest's angles; defaults to the front view. */
  readonly angle?: number;
}

export function findFamily(manifest: StyleManifest, familyId: string): StyleFamily {
  const family = manifest.families.find((candidate) => candidate.id === familyId);
  if (!family) throw new ManifestError(`Style pack "${manifest.id}" has no family "${familyId}".`);
  return family;
}

export function findStatue(family: StyleFamily, statueId: string): StyleStatue {
  const statue = family.statues.find((candidate) => candidate.id === statueId);
  if (!statue) throw new ManifestError(`Family "${family.id}" has no statue "${statueId}".`);
  return statue;
}

/** Stages below branchAt × stages show the family's shared rough-out, not a specific statue. */
export function isSharedStage(
  manifest: StyleManifest,
  family: StyleFamily,
  stage: number,
): boolean {
  return stage < family.branchAt * manifest.stages;
}

/** Whether a stage is rendered in every finish level: from `finishFrom` (default: the final stage). */
export function hasFinishLevels(manifest: StyleManifest, stage: number): boolean {
  return stage >= (manifest.finishFrom ?? manifest.stages - 1);
}

/** Statue frames with finish levels are named `<stage>-<finish>`, others just `<stage>`. */
export function stageToken(
  manifest: StyleManifest,
  statue: StyleStatue,
  stage: number,
  finish: FinishLevel,
): string {
  if (!hasFinishLevels(manifest, stage)) return String(stage);
  const available = statue.finishes.includes(finish) ? finish : statue.finishes.at(-1);
  return `${stage}-${available ?? finish}`;
}

/** Resolves the pack-relative path of the frame to show. */
export function resolveFramePath(manifest: StyleManifest, request: FrameRequest): string {
  const { stage, theme } = request;
  if (!Number.isInteger(stage) || stage < 0 || stage >= manifest.stages) {
    throw new ManifestError(
      `Stage ${stage} is outside 0–${manifest.stages - 1} for pack "${manifest.id}".`,
    );
  }
  if (!manifest.themes.includes(theme)) {
    throw new ManifestError(
      `Pack "${manifest.id}" has no "${theme}" theme (has: ${manifest.themes.join(', ')}).`,
    );
  }
  const angle = request.angle ?? 0;
  if (!manifest.angles.includes(angle)) {
    throw new ManifestError(
      `Pack "${manifest.id}" has no ${angle}° view (has: ${manifest.angles.join(', ')}).`,
    );
  }
  const family = findFamily(manifest, request.familyId);
  const statue = findStatue(family, request.statueId);
  const [template, token] = isSharedStage(manifest, family, stage)
    ? [family.sharedFrames, String(stage)]
    : [statue.frames, stageToken(manifest, statue, stage, request.finish)];
  return template
    .replaceAll('{theme}', theme)
    .replaceAll('{stage}', token)
    .replaceAll('{angle}', String(angle));
}

/** Every frame path a pack must contain, for validation and asset generation. */
export function allFramePaths(manifest: StyleManifest): string[] {
  const paths = new Set<string>();
  for (const family of manifest.families) {
    for (const statue of family.statues) {
      for (const theme of manifest.themes) {
        for (let stage = 0; stage < manifest.stages; stage++) {
          for (const finish of statue.finishes) {
            for (const angle of manifest.angles) {
              paths.add(
                resolveFramePath(manifest, {
                  familyId: family.id,
                  statueId: statue.id,
                  theme,
                  stage,
                  finish,
                  angle,
                }),
              );
            }
          }
        }
      }
    }
  }
  return [...paths].sort();
}

const MIME_TYPES: Readonly<Record<string, string>> = {
  png: 'image/png',
  webp: 'image/webp',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
};

export function frameMimeType(path: string): string {
  const extension = path.slice(path.lastIndexOf('.') + 1).toLowerCase();
  const mime = MIME_TYPES[extension];
  if (!mime) throw new ManifestError(`Unsupported frame format ".${extension}" in "${path}".`);
  return mime;
}
