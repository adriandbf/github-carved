import { describe, expect, it } from 'vitest';

import { finishLevelFor, getRules, RULES_V1 } from '../src';

describe('getRules', () => {
  it('returns rules by version', () => {
    expect(getRules('v1')).toBe(RULES_V1);
  });

  it('rejects unknown versions with the known list', () => {
    expect(() => getRules('v99')).toThrow(/Unknown rules version "v99". Known: v1/);
  });
});

describe('finishLevelFor', () => {
  it.each([
    [0, 'rough'],
    [0.49, 'rough'],
    [0.5, 'worked'],
    [0.89, 'worked'],
    [0.9, 'polished'],
    [1, 'polished'],
  ] as const)('maps activity score %d to %s', (score, finish) => {
    expect(finishLevelFor(score, RULES_V1)).toBe(finish);
  });
});
