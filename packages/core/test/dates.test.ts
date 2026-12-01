import { describe, expect, it } from 'vitest';

import {
  addDays,
  CarvedError,
  dayOfYear,
  daysInYear,
  forEachDay,
  fromEpochDay,
  parseIsoDate,
  toEpochDay,
  weekday,
} from '../src';

describe('parseIsoDate', () => {
  it('parses a valid date', () => {
    expect(parseIsoDate('2026-11-30')).toEqual({ year: 2026, month: 11, day: 30 });
  });

  it('accepts Feb 29 only in leap years', () => {
    expect(parseIsoDate('2024-02-29').day).toBe(29);
    expect(() => parseIsoDate('2025-02-29')).toThrow(CarvedError);
  });

  it.each(['2026-13-01', '2026-1-01', '2026-01-01T00:00:00Z', ''])('rejects %j', (value) => {
    expect(() => parseIsoDate(value)).toThrow(/Invalid calendar date/);
  });
});

describe('day arithmetic', () => {
  it('round-trips epoch days', () => {
    expect(toEpochDay('1970-01-01')).toBe(0);
    expect(fromEpochDay(toEpochDay('2024-02-29'))).toBe('2024-02-29');
  });

  it('adds days across month and year boundaries', () => {
    expect(addDays('2024-02-28', 1)).toBe('2024-02-29');
    expect(addDays('2025-12-31', 1)).toBe('2026-01-01');
    expect(addDays('2026-01-01', -1)).toBe('2025-12-31');
  });

  it('counts days in leap and common years', () => {
    expect(daysInYear(2024)).toBe(366);
    expect(daysInYear(2026)).toBe(365);
    expect(daysInYear(1900)).toBe(365);
    expect(daysInYear(2000)).toBe(366);
  });

  it('computes the 1-based day of year', () => {
    expect(dayOfYear('2026-01-01')).toBe(1);
    expect(dayOfYear('2024-03-01')).toBe(61);
    expect(dayOfYear('2024-12-31')).toBe(366);
  });

  it('computes weekdays with Sunday as 0', () => {
    expect(weekday('1970-01-01')).toBe(4);
    expect(weekday('2026-01-04')).toBe(0);
    expect(weekday('2026-11-30')).toBe(1);
    expect(weekday('1969-12-31')).toBe(3);
  });

  it('visits every day in an inclusive range', () => {
    const visited: string[] = [];
    forEachDay('2024-02-27', '2024-03-01', (date) => visited.push(date));
    expect(visited).toEqual(['2024-02-27', '2024-02-28', '2024-02-29', '2024-03-01']);
  });

  it('visits nothing when the range is empty', () => {
    const visited: string[] = [];
    forEachDay('2026-01-02', '2026-01-01', (date) => visited.push(date));
    expect(visited).toEqual([]);
  });
});
