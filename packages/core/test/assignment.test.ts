import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import { assignStatue, statueIndex } from '../src';

/** Independent reference implementation of random-v1 using Node's crypto. */
function referenceIndex(username: string, year: number, count: number): number {
  return (
    createHash('sha256').update(`${username.toLowerCase()}:${year}`).digest().readUInt32BE(0) %
    count
  );
}

describe('statueIndex', () => {
  it('matches SHA-256(lowercase(username):year) mod n', async () => {
    for (const [username, year, count] of [
      ['adrian', 2026, 3],
      ['Adrian-Fixture', 2025, 7],
      ['a', 2024, 2],
    ] as const) {
      expect(await statueIndex(username, year, count)).toBe(referenceIndex(username, year, count));
    }
  });

  it('ignores username case', async () => {
    expect(await statueIndex('ADRIAN', 2026, 5)).toBe(await statueIndex('adrian', 2026, 5));
  });

  it('is stable across calls', async () => {
    const first = await statueIndex('adrian', 2026, 10);
    expect(await statueIndex('adrian', 2026, 10)).toBe(first);
  });

  it('can assign a different statue in a different year', async () => {
    const indices = new Set<number>();
    for (let year = 2015; year <= 2035; year++) indices.add(await statueIndex('adrian', year, 3));
    expect(indices.size).toBeGreaterThan(1);
  });

  it('spreads users roughly evenly', async () => {
    const buckets = [0, 0, 0];
    for (let user = 0; user < 3000; user++)
      buckets[await statueIndex(`adrian-${user}`, 2026, 3)]!++;
    for (const bucket of buckets) expect(bucket).toBeGreaterThan(850);
  });

  it.each([0, -1, 1.5])('rejects statue count %d', async (count) => {
    await expect(statueIndex('adrian', 2026, count)).rejects.toThrow(/Statue count/);
  });

  it('rejects an empty username', async () => {
    await expect(statueIndex('', 2026, 3)).rejects.toThrow(/Username/);
  });
});

describe('assignStatue', () => {
  it('returns the statue at the hashed index', async () => {
    const statues = [{ id: 'stoic-01' }, { id: 'poet-02' }, { id: 'orator-03' }];
    const statue = await assignStatue('adrian', 2026, statues);
    expect(statue).toBe(statues[referenceIndex('adrian', 2026, 3)]);
  });

  it('rejects an empty family', async () => {
    await expect(assignStatue('adrian', 2026, [])).rejects.toThrow(/Statue count/);
  });
});
