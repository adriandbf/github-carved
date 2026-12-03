import type { RequestedMode } from '@carved/core';
import type { ThemeOption } from '@carved/render';

/** An invalid Action input; the message tells the user exactly what to fix. */
export class InputError extends Error {
  override readonly name = 'InputError';
}

/** `svg` is the README image; the rest are Wrapped extras built with ffmpeg. */
export type OutputKind = 'svg' | 'png' | 'gif' | 'mp4';

export interface OutputTarget {
  readonly path: string;
  readonly kind: OutputKind;
  readonly theme: ThemeOption;
  /** Overrides the `mode` input for this file when set. Only for `svg` outputs. */
  readonly mode: RequestedMode | null;
}

export interface ActionConfig {
  readonly userName: string;
  readonly token: string;
  readonly outputs: readonly OutputTarget[];
  readonly mode: RequestedMode;
  readonly year: number;
  readonly stylePack: string;
  readonly caption: boolean;
  /** Branch the outputs are published to, or null to only write them locally. */
  readonly pushToBranch: string | null;
  /** Keep the README's image section up to date (needs pushToBranch). */
  readonly updateReadme: boolean;
  /** A statue id the user chose, or null to pick one from their contributor style. */
  readonly statue: string | null;
}

const THEMES: readonly ThemeOption[] = ['light', 'dark', 'auto'];
const RASTER_THEMES: readonly ThemeOption[] = ['light', 'dark'];
const KINDS: readonly OutputKind[] = ['svg', 'png', 'gif', 'mp4'];
const MODES: readonly RequestedMode[] = ['monthly', 'wrapped', 'auto'];
const STYLE_PACK_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
/** A conservative subset of valid git branch names. */
const BRANCH_PATTERN = /^(?!\/)(?!.*\/\/)(?!.*\.\.)(?!.*\/$)(?!.*\.lock$)[A-Za-z0-9._/-]+$/;
/** GitHub launched in 2008; there are no contributions before that. */
const FIRST_YEAR = 2008;

const oneOf = <T extends string>(allowed: readonly T[], value: string, label: string): T => {
  if ((allowed as readonly string[]).includes(value)) return value as T;
  throw new InputError(`Invalid ${label} "${value}". Use one of: ${allowed.join(', ')}.`);
};

/**
 * Parses newline-separated output paths with optional `?theme=` and `?mode=` options.
 * The extension picks the output: .svg (README image), .png (Wrapped share image),
 * .gif or .mp4 (Wrapped stage-by-stage reveal).
 */
export function parseOutputs(text: string): OutputTarget[] {
  const lines = text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  if (lines.length === 0) throw new InputError('The outputs input lists no files.');
  return lines.map((line) => {
    const [path = '', query = ''] = line.split('?', 2);
    const extension = path.slice(path.lastIndexOf('.') + 1).toLowerCase();
    if (!path.includes('.') || !(KINDS as readonly string[]).includes(extension)) {
      throw new InputError(`Output "${path}" must end in .svg, .png, .gif or .mp4.`);
    }
    const kind = extension as OutputKind;
    let theme: ThemeOption = 'light';
    let mode: RequestedMode | null = null;
    for (const [key, value] of new URLSearchParams(query)) {
      if (key === 'theme') {
        theme = oneOf(kind === 'svg' ? THEMES : RASTER_THEMES, value, `theme for ${path}`);
      } else if (key === 'mode' && kind === 'svg') {
        mode = oneOf(MODES, value, `mode for ${path}`);
      } else if (key === 'mode') {
        throw new InputError(`${path} is always a Wrapped ${kind}; remove ?mode=.`);
      } else {
        throw new InputError(`Unknown option "${key}" for ${path}. Supported: theme, mode.`);
      }
    }
    return { path, kind, theme, mode };
  });
}

export function parseYear(text: string, currentYear: number): number {
  if (text.trim() === '') return currentYear;
  const year = Number(text);
  if (!Number.isInteger(year) || year < FIRST_YEAR || year > currentYear) {
    throw new InputError(
      `Invalid year "${text}". Use a year from ${FIRST_YEAR} to ${currentYear}.`,
    );
  }
  return year;
}

export interface RawInputs {
  readonly githubUserName: string;
  readonly githubToken: string;
  readonly outputs: string;
  readonly mode: string;
  readonly year: string;
  readonly stylePack: string;
  readonly caption: boolean;
  readonly pushToBranch: string;
  readonly updateReadme: boolean;
  readonly statue: string;
}

export function parseInputs(raw: RawInputs, currentYear: number): ActionConfig {
  const userName = raw.githubUserName.trim();
  if (userName === '') throw new InputError('github_user_name is required.');
  if (raw.githubToken === '')
    throw new InputError('github_token is empty. Leave it unset to use the default token.');
  const stylePack = raw.stylePack.trim();
  if (!STYLE_PACK_PATTERN.test(stylePack))
    throw new InputError(`Invalid style_pack "${stylePack}".`);
  const pushToBranch = raw.pushToBranch.trim() || null;
  if (pushToBranch !== null && !BRANCH_PATTERN.test(pushToBranch)) {
    throw new InputError(`Invalid push_to_branch "${pushToBranch}".`);
  }
  const statue = raw.statue.trim() || null;
  if (statue !== null && !STYLE_PACK_PATTERN.test(statue)) {
    throw new InputError(`Invalid statue "${statue}".`);
  }
  if (raw.updateReadme && pushToBranch === null) {
    throw new InputError(
      'update_readme links to the published images, so it needs push_to_branch.',
    );
  }
  return {
    userName,
    token: raw.githubToken,
    outputs: parseOutputs(raw.outputs),
    mode: oneOf(MODES, raw.mode.trim() || 'auto', 'mode'),
    year: parseYear(raw.year, currentYear),
    stylePack,
    caption: raw.caption,
    pushToBranch,
    updateReadme: raw.updateReadme,
    statue,
  };
}
