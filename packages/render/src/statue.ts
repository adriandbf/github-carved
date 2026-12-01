import { resolveMode } from '@carved/core';
import type { PackFileLoader } from '@carved/style-packs';

import {
  planCarving,
  RENDER_VERSION,
  renderPlan,
  type CarvingPlan,
  type CarvingPlanRequest,
  type CarvingSummary,
} from './carving';
import { planWrapped, renderWrappedPlan, type WrappedPlan } from './wrapped';

/** A monthly crossfade or a December Wrapped, depending on the resolved mode. */
export type StatuePlan = CarvingPlan | WrappedPlan;

/** Plans the right image for the request's mode: monthly carving, or Wrapped from December 15. */
export async function planStatue(
  request: CarvingPlanRequest,
): Promise<{ plan: StatuePlan; summary: CarvingSummary }> {
  const mode = resolveMode(request.mode, request.year, request.asOf, request.rules);
  if (mode === 'wrapped') {
    const { plan, summary } = await planWrapped(request);
    return { plan, summary };
  }
  return planCarving({ ...request, mode });
}

export function renderStatuePlan(plan: StatuePlan, loadFile: PackFileLoader): Promise<string> {
  return plan.kind === 'wrapped' ? renderWrappedPlan(plan, loadFile) : renderPlan(plan, loadFile);
}

/** A string that changes whenever the SVG rendered from `plan` would change. */
export function planFingerprint(plan: StatuePlan): string {
  return JSON.stringify([RENDER_VERSION, plan]);
}
