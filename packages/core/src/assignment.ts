import { CarvedError } from './errors';

export interface StatueRef {
  readonly id: string;
}

export const ASSIGNMENT_RULE_RANDOM_V1 = 'random-v1';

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
