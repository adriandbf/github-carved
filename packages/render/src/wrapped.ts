import {
  assignStatue,
  computeWrappedStats,
  endOfYear,
  minDate,
  type FinishLevel,
  type WrappedStats,
} from '@carved/core';
import {
  frameMimeType,
  isSharedStage,
  resolveFramePath,
  type PackFileLoader,
  type StyleManifest,
} from '@carved/style-packs';

import { primaryFamily, type CarvingPlanRequest, type CarvingSummary } from './carving';
import { formatCount, monthName, plural, shortDate, weekdayName } from './format';
import type { ThemeName } from './style';
import { renderWrappedSvg, type StatCard } from './wrapped-svg';

/** Where the README Wrapped reveal stops: about three quarters of the way through. */
const LATE_STAGE_FRACTION = 0.7;
const THEMES_FOR_AUTO: readonly ThemeName[] = ['light', 'dark'];
const OTHER_LANGUAGES_SHOWN = 2;

/** Everything needed to render the Wrapped README SVG, computed without loading frames. */
export interface WrappedPlan {
  readonly kind: 'wrapped';
  readonly pack: string;
  readonly frames: readonly { readonly theme: ThemeName; readonly stagePaths: readonly string[] }[];
  readonly cards: readonly StatCard[];
  readonly caption: string;
  readonly title: string;
}

export interface WrappedResult {
  readonly plan: WrappedPlan;
  readonly summary: CarvingSummary;
  readonly stats: WrappedStats;
  readonly statueName: string;
  readonly finish: FinishLevel;
}

/**
 * The four key stages the README Wrapped steps through: the untouched block, the
 * shared rough-out, a late stage, and the finished statue.
 */
export function keyStages(manifest: StyleManifest): number[] {
  const family = primaryFamily(manifest);
  const finalStage = manifest.stages - 1;
  let lastShared = 0;
  while (lastShared + 1 < finalStage && isSharedStage(manifest, family, lastShared + 1))
    lastShared++;
  const late = Math.round(LATE_STAGE_FRACTION * finalStage);
  return [...new Set([0, lastShared, late, finalStage])].sort((a, b) => a - b);
}

/** The frame path of every stage, in order, ending with the statue's finish. */
export function revealFramePaths(
  manifest: StyleManifest,
  statueId: string,
  theme: ThemeName,
  finish: FinishLevel,
): string[] {
  const family = primaryFamily(manifest);
  return Array.from({ length: manifest.stages }, (_, stage) =>
    resolveFramePath(manifest, { familyId: family.id, statueId, theme, stage, finish }),
  );
}

export async function planWrapped(request: CarvingPlanRequest): Promise<WrappedResult> {
  const { history, year, manifest, rules } = request;
  const stats = computeWrappedStats({
    history,
    year,
    asOf: minDate(request.asOf, endOfYear(year)),
    rules,
  });
  const family = primaryFamily(manifest);
  const statue = await assignStatue(history.login, year, family.statues);
  const stages = keyStages(manifest);
  const themes = request.theme === 'auto' ? THEMES_FOR_AUTO : [request.theme];

  const plan: WrappedPlan = {
    kind: 'wrapped',
    pack: `${manifest.id}@${manifest.version}`,
    frames: themes.map((theme) => {
      const all = revealFramePaths(manifest, statue.id, theme, stats.finish);
      return { theme, stagePaths: stages.map((stage) => all[stage] ?? '') };
    }),
    cards: statCards(stats),
    caption: `${year} · ${statue.name} · ${stats.finish} finish`,
    title: `GitHub Carved Wrapped: ${history.login}'s ${year}, ${formatCount(stats.totalContributions)} contributions, ${statue.name} with a ${stats.finish} finish`,
  };
  const finalStage = manifest.stages - 1;
  return {
    plan,
    stats,
    statueName: statue.name,
    finish: stats.finish,
    summary: {
      mode: 'wrapped',
      progress: 1,
      stage: finalStage,
      previousStage: stages.at(-2) ?? finalStage,
      finish: stats.finish,
      statueId: statue.id,
      statueName: statue.name,
    },
  };
}

/** The stat cards, in reveal order. */
export function statCards(stats: WrappedStats): StatCard[] {
  const streak = stats.longestStreak;
  const [topLanguage, ...otherLanguages] = stats.topLanguages;
  return [
    {
      label: 'Contributions',
      value: formatCount(stats.totalContributions),
      detail: `${plural(stats.commits, 'commit')} · ${plural(stats.pullRequests, 'PR')} · ${plural(stats.reviews, 'review')}`,
    },
    {
      label: 'Longest streak',
      value: streak.length > 0 ? plural(streak.length, 'day') : 'No streak yet',
      detail:
        streak.start && streak.end
          ? `${shortDate(streak.start)} – ${shortDate(streak.end)}`
          : 'One contribution a day starts one',
    },
    {
      label: 'Busiest month',
      value: stats.busiestMonth ? monthName(stats.busiestMonth.month) : '—',
      detail: stats.busiestMonth
        ? `${plural(stats.busiestMonth.count, 'contribution')}${stats.busiestWeekday ? ` · mostly ${weekdayName(stats.busiestWeekday.weekday)}s` : ''}`
        : 'No contributions yet',
    },
    {
      label: 'Top language',
      value: topLanguage?.language ?? '—',
      detail:
        otherLanguages.length > 0
          ? `then ${otherLanguages
              .slice(0, OTHER_LANGUAGES_SHOWN)
              .map((entry) => entry.language)
              .join(' · ')}`
          : topLanguage
            ? plural(topLanguage.commits, 'commit')
            : 'No language data',
    },
  ];
}

export async function renderWrappedPlan(
  plan: WrappedPlan,
  loadFile: PackFileLoader,
): Promise<string> {
  const frames = [];
  for (const { theme, stagePaths } of plan.frames) {
    const stages = [];
    for (const path of stagePaths)
      stages.push({ mimeType: frameMimeType(path), bytes: await loadFile(path) });
    frames.push({ theme, stages });
  }
  return renderWrappedSvg({ frames, cards: plan.cards, caption: plan.caption, title: plan.title });
}
