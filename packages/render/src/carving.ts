import {
  addDays,
  assignStatue,
  computeProgress,
  endOfYear,
  finishLevelFor,
  formatIsoDate,
  minDate,
  parseIsoDate,
  resolveMode,
  stageForProgress,
  type CarveMode,
  type CarvingRules,
  type ContributionHistory,
  type FinishLevel,
  type IsoDate,
  type RequestedMode,
} from '@carved/core';
import {
  frameMimeType,
  isSharedStage,
  ManifestError,
  resolveFramePath,
  type PackFileLoader,
  type StyleFamily,
  type StyleManifest,
  type StyleStatue,
} from '@carved/style-packs';

import { renderCarvedSvg, type EmbeddedImage, type ThemedFrames, type ThemeName } from './svg';

export type ThemeOption = ThemeName | 'auto';

export interface CarvingRequest {
  readonly history: ContributionHistory;
  readonly year: number;
  readonly asOf: IsoDate;
  readonly mode: RequestedMode;
  readonly theme: ThemeOption;
  readonly caption: boolean;
  readonly manifest: StyleManifest;
  readonly loadFile: PackFileLoader;
  readonly rules: CarvingRules;
}

export interface CarvingSummary {
  readonly mode: CarveMode;
  readonly progress: number;
  readonly stage: number;
  readonly previousStage: number;
  readonly finish: FinishLevel | null;
  readonly statueId: string;
  /** Null while the shared rough-out is shown and the statue is still a surprise. */
  readonly statueName: string | null;
}

export interface CarvingResult {
  readonly svg: string;
  readonly summary: CarvingSummary;
}

const THEMES_FOR_AUTO: readonly ThemeName[] = ['light', 'dark'];
const PERCENT = 100;

/** Whole percent carved, rounded down so 100% only ever means fully carved. */
export function progressPercent(progress: number): number {
  return Math.floor(progress * PERCENT);
}

/**
 * Computes this month's and last month's carving stage and renders the SVG
 * that crossfades between them.
 */
export async function renderCarving(request: CarvingRequest): Promise<CarvingResult> {
  const { history, year, manifest, rules } = request;
  const asOf = minDate(request.asOf, endOfYear(year));
  const mode = resolveMode(request.mode, year, request.asOf, rules);
  const current = computeProgress({ history, year, asOf, mode, rules });
  const previous = computeProgress({
    history,
    year,
    asOf: endOfPreviousMonth(asOf),
    mode: 'monthly',
    rules,
  });

  const stage = stageForProgress(current.progress, manifest.stages);
  const previousStage = stageForProgress(previous.progress, manifest.stages);
  const finish = current.finish ?? finishLevelFor(current.activityScore, rules);
  // v1 packs have a single family; families will be chosen per user later.
  const family = manifest.families[0];
  if (!family) throw new ManifestError(`Style pack "${manifest.id}" has no families.`);
  const statue = await assignStatue(history.login, year, family.statues);
  const revealed = !isSharedStage(manifest, family, stage);

  const themes = request.theme === 'auto' ? THEMES_FOR_AUTO : [request.theme];
  const frames: ThemedFrames[] = [];
  for (const theme of themes) {
    const load = (frameStage: number) =>
      loadFrame(request, family, statue, theme, frameStage, finish);
    frames.push({
      theme,
      previous: previousStage === stage ? null : await load(previousStage),
      current: await load(stage),
    });
  }

  const caption = request.caption
    ? captionText(year, mode, current.progress, revealed ? statue : null, finish)
    : null;
  const month = parseIsoDate(asOf).month;
  const svg = renderCarvedSvg({
    width: manifest.frameSize[0],
    height: manifest.frameSize[1],
    frames,
    caption,
    title: `GitHub Carved: ${history.login}'s ${year} statue, ${progressPercent(current.progress)}% carved`,
    overlaySeed: `${history.login.toLowerCase()}:${year}-${month}`,
  });

  return {
    svg,
    summary: {
      mode,
      progress: current.progress,
      stage,
      previousStage,
      finish: mode === 'wrapped' ? finish : null,
      statueId: statue.id,
      statueName: revealed ? statue.name : null,
    },
  };
}

function captionText(
  year: number,
  mode: CarveMode,
  progress: number,
  statue: StyleStatue | null,
  finish: FinishLevel,
): string {
  const parts =
    mode === 'wrapped'
      ? [String(year), 'revealed', statue?.name, `${finish} finish`]
      : [String(year), `${progressPercent(progress)}% carved`, statue?.name];
  return parts.filter((part) => part !== undefined).join(' · ');
}

/** Last day of the month before `date`. In January that is Dec 31 of the previous year. */
export function endOfPreviousMonth(date: IsoDate): IsoDate {
  const { year, month } = parseIsoDate(date);
  return addDays(formatIsoDate({ year, month, day: 1 }), -1);
}

async function loadFrame(
  request: CarvingRequest,
  family: StyleFamily,
  statue: StyleStatue,
  theme: ThemeName,
  stage: number,
  finish: FinishLevel,
): Promise<EmbeddedImage> {
  const path = resolveFramePath(request.manifest, {
    familyId: family.id,
    statueId: statue.id,
    theme,
    stage,
    finish,
  });
  return { mimeType: frameMimeType(path), bytes: await request.loadFile(path) };
}
