import { CONTRIBUTOR_STYLES } from '@carved/core';
import { z } from 'zod';

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SEMVER = /^\d+\.\d+\.\d+$/;
const DEFAULT_BRANCH_AT = 0.3;

const slug = z.string().regex(SLUG, 'must be lowercase words separated by hyphens');
const frameTemplate = z
  .string()
  .refine((value) => value.includes('{theme}') && value.includes('{stage}'), {
    message: 'must contain {theme} and {stage} placeholders',
  });

export const FINISH_LEVELS = ['rough', 'worked', 'polished'] as const;
export type FinishLevel = (typeof FINISH_LEVELS)[number];

const creditSchema = z.object({
  source: z.string().min(1),
  license: z.string().min(1),
  url: z.url(),
});

const statueSchema = z.object({
  id: slug,
  name: z.string().min(1),
  frames: frameTemplate,
  finishes: z.array(z.enum(FINISH_LEVELS)).min(1),
  credit: creditSchema,
  /** Contributor styles the statue suits; untagged statues can go to anyone. */
  styles: z.array(z.enum(CONTRIBUTOR_STYLES)).min(1).optional(),
  /** First year the statue is assigned automatically; users can still pick it by id. */
  fromYear: z.number().int().min(2000).optional(),
});

const familySchema = z.object({
  id: slug,
  branchAt: z.number().gt(0).lt(1).default(DEFAULT_BRANCH_AT),
  sharedFrames: frameTemplate,
  statues: z.array(statueSchema).min(1),
});

export const manifestSchema = z
  .object({
    id: slug,
    version: z.string().regex(SEMVER, 'must be a MAJOR.MINOR.PATCH version'),
    stages: z.number().int().min(2),
    frameSize: z.tuple([z.number().int().positive(), z.number().int().positive()]),
    themes: z.array(z.string().min(1)).min(1),
    /** Yaw angles (degrees) each stage is rendered at, for the sway; 0 is the front view. */
    angles: z.array(z.number().int().min(-90).max(90)).min(1).default([0]),
    /** First stage rendered in every finish level (defaults to the final stage only). */
    finishFrom: z.number().int().min(0).optional(),
    /**
     * How the pack's GitHub Releases are laid out: one release, or one per statue (for
     * its frames under `statues/<id>/`) beside a main one, to stay under GitHub's limit
     * on assets per release.
     */
    releaseLayout: z.enum(['single', 'per-statue']).default('single'),
    families: z.array(familySchema).min(1),
  })
  .superRefine((manifest, context) => {
    const duplicate = (values: readonly string[]) =>
      values.find((value, index) => values.indexOf(value) !== index);
    const checks: [string, string | undefined][] = [
      ['theme', duplicate(manifest.themes)],
      ['family id', duplicate(manifest.families.map((family) => family.id))],
      [
        'statue id',
        duplicate(manifest.families.flatMap((family) => family.statues.map((statue) => statue.id))),
      ],
    ];
    if (manifest.finishFrom !== undefined && manifest.finishFrom > manifest.stages - 1) {
      context.addIssue({ code: 'custom', message: 'finishFrom must be at most the final stage' });
    }
    if (!manifest.angles.includes(0)) {
      context.addIssue({ code: 'custom', message: 'angles must include 0, the front view' });
    }
    const angleList = manifest.angles.map(String);
    const sortedAngles = [...manifest.angles].sort((a, b) => a - b).map(String);
    if (angleList.join() !== sortedAngles.join()) {
      context.addIssue({ code: 'custom', message: 'angles must be in ascending order' });
    }
    checks.push(['angle', duplicate(angleList)]);
    const templates = manifest.families.flatMap((family) => [
      family.sharedFrames,
      ...family.statues.map((statue) => statue.frames),
    ]);
    if (manifest.angles.length > 1 && templates.some((template) => !template.includes('{angle}'))) {
      context.addIssue({
        code: 'custom',
        message: 'frame templates must contain {angle} when there is more than one angle',
      });
    }
    if (manifest.releaseLayout === 'per-statue') {
      const misplaced = manifest.families
        .flatMap((family) => family.statues)
        .find((statue) => !statue.frames.startsWith(`statues/${statue.id}/`));
      if (misplaced) {
        context.addIssue({
          code: 'custom',
          message: `statue "${misplaced.id}" frames must live under statues/${misplaced.id}/ for per-statue releases`,
        });
      }
    }
    for (const family of manifest.families) {
      if (family.branchAt * manifest.stages > manifest.stages - 1) {
        context.addIssue({
          code: 'custom',
          message: `family "${family.id}" branches after the final stage; lower branchAt or add stages`,
        });
      }
    }
    for (const [label, value] of checks) {
      if (value !== undefined)
        context.addIssue({ code: 'custom', message: `duplicate ${label} "${value}"` });
    }
  });

export type StyleManifest = z.infer<typeof manifestSchema>;
export type StatueManifest = StyleManifest['families'][number]['statues'][number];

export class ManifestError extends Error {
  override readonly name = 'ManifestError';
}

/** Validates a style pack manifest, listing every problem in the error message. */
export function parseManifest(input: unknown): StyleManifest {
  const result = manifestSchema.safeParse(input);
  if (!result.success) {
    const problems = result.error.issues.map((issue) => {
      const path = issue.path.length > 0 ? issue.path.join('.') : '(root)';
      return `${path}: ${issue.message}`;
    });
    throw new ManifestError(`Invalid style pack manifest:\n- ${problems.join('\n- ')}`);
  }
  return result.data;
}
