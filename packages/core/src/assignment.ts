import { CarvedError } from './errors';
import type { ContributorStyle } from './profile';

export interface StatueRef {
  readonly id: string;
  /** Contributor styles this statue suits (commits-v1); untagged statues suit everyone. */
  readonly styles?: readonly ContributorStyle[] | undefined;
  /**
   * First year the statue is assigned automatically. Statues added to a pack mid-year
   * set this to the next year, so nobody's statue changes before their reveal.
   */
  readonly fromYear?: number | undefined;
}

export const ASSIGNMENT_RULE_RANDOM_V1 = 'random-v1';
export const ASSIGNMENT_RULE_COMMITS_V1 = 'commits-v1';
export type AssignmentRule = typeof ASSIGNMENT_RULE_RANDOM_V1 | typeof ASSIGNMENT_RULE_COMMITS_V1;

/**
 * Year pinning: earlier years keep the rule they were carved with, so a past
 * statue never changes. commits-v1 applies from this year on.
 */
export const COMMITS_V1_FROM_YEAR = 2026;

export function assignmentRuleFor(year: number): AssignmentRule {
  return year >= COMMITS_V1_FROM_YEAR ? ASSIGNMENT_RULE_COMMITS_V1 : ASSIGNMENT_RULE_RANDOM_V1;
}

/**
 * random-v1: index = SHA-256(lowercase(username) + ":" + year) mod n.
 * Uses Web Crypto, which Node and Workers both provide.
 */
export async function statueIndex(
  username: string,
  year: number,
  statueCount: number,
): Promise<number> {
  if (!Number.isInteger(statueCount) || statueCount < 1) {
    throw new CarvedError(
      'INVALID_INPUT',
      `Statue count must be a positive integer, got ${statueCount}.`,
    );
  }
  if (username.length === 0) {
    throw new CarvedError('INVALID_INPUT', 'Username must not be empty.');
  }
  const key = `${username.toLowerCase()}:${year}`;
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key));
  // The first 32 bits are plenty; modulo bias is negligible for a handful of statues.
  return new DataView(digest).getUint32(0) % statueCount;
}

/** Picks a user's statue for a year from a family, deterministically. */
export async function assignStatue<T extends StatueRef>(
  username: string,
  year: number,
  statues: readonly T[],
): Promise<T> {
  const index = await statueIndex(username, year, statues.length);
  const statue = statues[index];
  if (!statue) {
    throw new CarvedError('INVALID_INPUT', `No statue at index ${index}.`);
  }
  return statue;
}

export interface StatueChoice<T extends StatueRef> {
  readonly username: string;
  readonly year: number;
  readonly statues: readonly T[];
  /** The contributor's style (see contributorProfile). */
  readonly style: ContributorStyle;
  /** A statue id the user asked for, which wins over any rule. */
  readonly requested?: string | null;
}

/**
 * Picks the statue for a user and year. A requested statue wins; otherwise only
 * statues available that year are considered (see StatueRef.fromYear). commits-v1
 * narrows those to statues tagged with the user's style (or all of them, if none is)
 * and hashes within those, while random-v1 hashes across all of them.
 */
export async function chooseStatue<T extends StatueRef>(choice: StatueChoice<T>): Promise<T> {
  const { statues, requested } = choice;
  if (requested) {
    const statue = statues.find((candidate) => candidate.id === requested);
    if (!statue) {
      const known = statues.map((candidate) => candidate.id).join(', ');
      throw new CarvedError(
        'INVALID_INPUT',
        `Unknown statue "${requested}". This style pack has: ${known}.`,
      );
    }
    return statue;
  }
  const available = statues.filter((statue) => (statue.fromYear ?? choice.year) <= choice.year);
  const candidates = available.length > 0 ? available : statues;
  if (assignmentRuleFor(choice.year) === ASSIGNMENT_RULE_RANDOM_V1) {
    return assignStatue(choice.username, choice.year, candidates);
  }
  const suited = candidates.filter((statue) => statue.styles?.includes(choice.style));
  return assignStatue(choice.username, choice.year, suited.length > 0 ? suited : candidates);
}
