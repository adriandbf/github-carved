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

import { renderCarvedSvg, type ThemedFrames, type ThemeName } from './svg';

export type ThemeOption = ThemeName | 'auto';

/** Bump when the SVG markup changes, so caches keyed on a plan fingerprint are invalidated. */
export const RENDER_VERSION = '1';

export interface CarvingPlanRequest {
  readonly history: ContributionHistory;
  readonly year: number;
  readonly asOf: IsoDate;
  readonly mode: RequestedMode;
  readonly theme: ThemeOption;
  readonly caption: boolean;
  readonly manifest: StyleManifest;
  readonly rules: CarvingRules;
}

export interface CarvingRequest extends CarvingPlanRequest {
  readonly loadFile: PackFileLoader;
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

export interface PlannedFrames {
  readonly theme: ThemeName;
  readonly previousPath: string | null;
  readonly currentPath: string;
}

/** Everything needed to render an SVG, computed without loading any frames. */
export interface CarvingPlan {
  readonly pack: string;
  readonly width: number;
  readonly height: number;
  readonly frames: readonly PlannedFrames[];
  readonly caption: string | null;
  readonly title: string;
  readonly overlaySeed: string | null;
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
 * Works out this month's and last month's carving stage and which frames,
 * caption and overlay the SVG will use, without loading any frames.
 */
export async function planCarving(
  request: CarvingPlanRequest,
): Promise<{ plan: CarvingPlan; summary: CarvingSummary }> {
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
  const family = firstFamily(manifest);
  const statue = await assignStatue(history.login, year, family.statues);
  const revealed = !isSharedStage(manifest, family, stage);

  const frames = themesFor(request.theme).map((theme): PlannedFrames => {
    const path = (frameStage: number) =>
      resolveFramePath(manifest, {
        familyId: family.id,
        statueId: statue.id,
        theme,
        stage: frameStage,
        finish,
      });
    return {
      theme,
      previousPath: previousStage === stage ? null : path(previousStage),
      currentPath: path(stage),
    };
  });

  const month = parseIsoDate(asOf).month;
  const plan: CarvingPlan = {
    pack: `${manifest.id}@${manifest.version}`,
    width: manifest.frameSize[0],
    height: manifest.frameSize[1],
    frames,
    caption: request.caption
      ? captionText(year, mode, current.progress, revealed ? statue : null, finish)
      : null,
    title: `GitHub Carved: ${history.login}'s ${year} statue, ${progressPercent(current.progress)}% carved`,
    overlaySeed: `${history.login.toLowerCase()}:${year}-${month}`,
  };
  const summary: CarvingSummary = {
    mode,
    progress: current.progress,
    stage,
    previousStage,
    finish: mode === 'wrapped' ? finish : null,
    statueId: statue.id,
    statueName: revealed ? statue.name : null,
  };
  return { plan, summary };
}

/** A neutral untouched block with a message, for unknown users and outages. */
export function planPlaceholder(options: {
  readonly manifest: StyleManifest;
  readonly theme: ThemeOption;
  readonly message: string;
}): CarvingPlan {
  const { manifest } = options;
  const family = firstFamily(manifest);
  const statue = family.statues[0];
  if (!statue) throw new ManifestError(`Family "${family.id}" has no statues.`);
  return {
    pack: `${manifest.id}@${manifest.version}`,
    width: manifest.frameSize[0],
    height: manifest.frameSize[1],
    frames: themesFor(options.theme).map((theme) => ({
      theme,
      previousPath: null,
      currentPath: resolveFramePath(manifest, {
        familyId: family.id,
        statueId: statue.id,
        theme,
        stage: 0,
        finish: 'rough',
      }),
    })),
    caption: options.message,
    title: `GitHub Carved: ${options.message}`,
    overlaySeed: null,
  };
}

/** A string that changes whenever the SVG rendered from `plan` would change. */
export function planFingerprint(plan: CarvingPlan): string {
  return JSON.stringify([RENDER_VERSION, plan]);
}

/** Loads the planned frames and builds the SVG. */
export async function renderPlan(plan: CarvingPlan, loadFile: PackFileLoader): Promise<string> {
  const load = async (path: string) => ({
    mimeType: frameMimeType(path),
    bytes: await loadFile(path),
  });
  const frames: ThemedFrames[] = [];
  for (const planned of plan.frames) {
    frames.push({
      theme: planned.theme,
      previous: planned.previousPath === null ? null : await load(planned.previousPath),
      current: await load(planned.currentPath),
    });
  }
  return renderCarvedSvg({
    width: plan.width,
    height: plan.height,
    frames,
    caption: plan.caption,
    title: plan.title,
    overlaySeed: plan.overlaySeed,
  });
}

/** Plans and renders in one step: the SVG that crossfades last month's stage into this month's. */
export async function renderCarving(request: CarvingRequest): Promise<CarvingResult> {
  const { plan, summary } = await planCarving(request);
  return { svg: await renderPlan(plan, request.loadFile), summary };
}

/** Last day of the month before `date`. In January that is Dec 31 of the previous year. */
export function endOfPreviousMonth(date: IsoDate): IsoDate {
  const { year, month } = parseIsoDate(date);
  return addDays(formatIsoDate({ year, month, day: 1 }), -1);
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

function themesFor(theme: ThemeOption): readonly ThemeName[] {
  return theme === 'auto' ? THEMES_FOR_AUTO : [theme];
}

// v1 packs have a single family; families will be chosen per user later.
function firstFamily(manifest: StyleManifest): StyleFamily {
  const family = manifest.families[0];
  if (!family) throw new ManifestError(`Style pack "${manifest.id}" has no families.`);
  return family;
}
