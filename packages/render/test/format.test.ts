import { describe, expect, it } from 'vitest';

import { formatCount, monthName, plural, shortDate, weekdayName } from '../src';

describe('formatting', () => {
  it.each([
    [0, '0'],
    [999, '999'],
    [1000, '1,000'],
    [1234567, '1,234,567'],
  ])('formatCount(%i) = %s', (value, text) => {
    expect(formatCount(value)).toBe(text);
  });

  it('names months, weekdays and short dates without locale APIs', () => {
    expect(monthName(3)).toBe('March');
    expect(weekdayName(0)).toBe('Sunday');
    expect(shortDate('2024-02-29')).toBe('Feb 29');
  });

  it('pluralizes', () => {
    expect(plural(1, 'day')).toBe('1 day');
    expect(plural(1200, 'commit')).toBe('1,200 commits');
    expect(plural(0, 'PR')).toBe('0 PRs');
  });
});
