import {
  addDays,
  chooseStatue,
  computeProgress,
  contributorProfile,
  currentStreak,
  endOfYear,
  finishLevelFor,
  formatIsoDate,
  minDate,
  parseIsoDate,
  recentEffort,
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
export const RENDER_VERSION = '2';

/** A month this much busier than usual gets the liveliest chisel overlay. */
const FULL_EFFORT = 1.5;
/** The monthly caption mentions the current streak once it is this long. */
const STREAK_CAPTION_MIN_DAYS = 7;

export interface CarvingPlanRequest {
  readonly history: ContributionHistory;
  readonly year: number;
  readonly asOf: IsoDate;
  readonly mode: RequestedMode;
  readonly theme: ThemeOption;
  readonly caption: boolean;
  readonly manifest: StyleManifest;
  readonly rules: CarvingRules;
  /** A statue id the user chose; otherwise one is picked from their contributor style. */
  readonly statue?: string | null;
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
  /** The current stage at every angle (ascending), for packs rendered with a sway. */
  readonly sway: { readonly paths: readonly string[]; readonly frontIndex: number } | null;
}

/** Everything needed to render a monthly SVG, computed without loading any frames. */
export interface CarvingPlan {
  readonly kind: 'monthly';
  readonly pack: string;
  readonly width: number;
  readonly height: number;
  readonly frames: readonly PlannedFrames[];
  readonly caption: string | null;
  readonly title: string;
  readonly overlaySeed: string | null;
  /** 0–1: how lively the chisel overlay is, from the last few weeks' activity. */
  readonly overlayIntensity: number;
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
  const finish = current.finish ?? finishLevelFor(pace(current), rules);
  const previousFinish = finishLevelFor(pace(previous), rules);
  const family = primaryFamily(manifest);
  const statue = await statueFor(request, family);
  const revealed = !isSharedStage(manifest, family, stage);
  const streak = currentStreak(history, asOf).length;

  const frames = themesFor(request.theme).map((theme): PlannedFrames => {
    const path = (frameStage: number, frameFinish: FinishLevel, angle = 0) =>
      resolveFramePath(manifest, {
        familyId: family.id,
        statueId: statue.id,
        theme,
        stage: frameStage,
        finish: frameFinish,
        angle,
      });
    const currentPath = path(stage, finish);
    const previousPath = path(previousStage, previousFinish);
    return {
      theme,
      previousPath: previousPath === currentPath ? null : previousPath,
      currentPath,
      sway:
        manifest.angles.length > 1
          ? {
              paths: manifest.angles.map((angle) => path(stage, finish, angle)),
              frontIndex: manifest.angles.indexOf(0),
            }
          : null,
    };
  });

  const month = parseIsoDate(asOf).month;
  const plan: CarvingPlan = {
    kind: 'monthly',
    pack: `${manifest.id}@${manifest.version}`,
    width: manifest.frameSize[0],
    height: manifest.frameSize[1],
    frames,
    caption: request.caption
      ? captionText(year, mode, current.progress, revealed ? statue : null, finish, streak)
      : null,
    title: `GitHub Carved: ${history.login}'s ${year} statue, ${progressPercent(current.progress)}% carved`,
    overlaySeed: `${history.login.toLowerCase()}:${year}-${month}`,
    overlayIntensity: Math.min(1, recentEffort(history, year, asOf, rules) / FULL_EFFORT),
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
  const family = primaryFamily(manifest);
  const statue = family.statues[0];
  if (!statue) throw new ManifestError(`Family "${family.id}" has no statues.`);
  return {
    kind: 'monthly',
    pack: `${manifest.id}@${manifest.version}`,
    width: manifest.frameSize[0],
    height: manifest.frameSize[1],
    frames: themesFor(options.theme).map((theme) => ({
      theme,
      sway: null,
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
    overlayIntensity: 0,
  };
}

/** Loads the planned frames and builds the SVG. */
export async function renderPlan(plan: CarvingPlan, loadFile: PackFileLoader): Promise<string> {
  const load = async (path: string) => ({
    mimeType: frameMimeType(path),
    bytes: await loadFile(path),
  });
  const frames: ThemedFrames[] = [];
  for (const planned of plan.frames) {
    const sway = planned.sway
      ? {
          images: await Promise.all(planned.sway.paths.map(load)),
          frontIndex: planned.sway.frontIndex,
        }
      : null;
    frames.push({
      theme: planned.theme,
      previous: planned.previousPath === null ? null : await load(planned.previousPath),
      current: await load(planned.currentPath),
      sway,
    });
  }
  return renderCarvedSvg({
    width: plan.width,
    height: plan.height,
    frames,
    caption: plan.caption,
    title: plan.title,
    overlaySeed: plan.overlaySeed,
    overlayIntensity: plan.overlayIntensity,
  });
}

/** Plans and renders in one step: the SVG that crossfades last month's stage into this month's. */
export async function renderCarving(request: CarvingRequest): Promise<CarvingResult> {
  const { plan, summary } = await planCarving(request);
  return { svg: await renderPlan(plan, request.loadFile), summary };
}

/**
 * Activity relative to the calendar so far: 1 means on pace for the year's goal. It
 * picks the finish shown during the year, so steady effort looks polished all year.
 */
function pace(progress: { activityScore: number; timeFraction: number }): number {
  return progress.timeFraction > 0
    ? Math.min(1, progress.activityScore / progress.timeFraction)
    : 0;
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
  streak: number,
): string {
  const parts =
    mode === 'wrapped'
      ? [String(year), 'revealed', statue?.name, `${finish} finish`]
      : [
          String(year),
          `${progressPercent(progress)}% carved`,
          statue?.name,
          streak >= STREAK_CAPTION_MIN_DAYS ? `${streak}-day streak` : undefined,
        ];
  return parts.filter((part) => part !== undefined).join(' · ');
}

function themesFor(theme: ThemeOption): readonly ThemeName[] {
  return theme === 'auto' ? THEMES_FOR_AUTO : [theme];
}

/**
 * The user's statue for the year: their own pick, or one suited to how they
 * contribute (commits-v1; see contributorProfile and chooseStatue).
 */
export async function statueFor(
  request: CarvingPlanRequest,
  family: StyleFamily,
): Promise<StyleStatue> {
  const { history, year, rules } = request;
  const profile = contributorProfile(history, year, minDate(request.asOf, endOfYear(year)), rules);
  return chooseStatue({
    username: history.login,
    year,
    statues: family.statues,
    style: profile.style,
    requested: request.statue ?? null,
  });
}

// v1 packs have a single family; families will be chosen per user later.
export function primaryFamily(manifest: StyleManifest): StyleFamily {
  const family = manifest.families[0];
  if (!family) throw new ManifestError(`Style pack "${manifest.id}" has no families.`);
  return family;
}
