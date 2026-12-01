import { CarvedError } from './errors';

/**
 * Calendar-day helpers. Contribution dates are plain calendar days, so all
 * arithmetic is done on UTC day numbers and never with local-time getters.
 */

/** A calendar date formatted as `YYYY-MM-DD`. */
export type IsoDate = string;

export interface CalendarDate {
  readonly year: number;
  readonly month: number;
  readonly day: number;
}

const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;
const DAYS_PER_WEEK = 7;
/** 1970-01-01 (epoch day 0) was a Thursday. */
const EPOCH_WEEKDAY = 4;

/** Parses `YYYY-MM-DD`, rejecting malformed or impossible dates such as 2025-02-30. */
export function parseIsoDate(value: IsoDate): CalendarDate {
  const match = ISO_DATE_PATTERN.exec(value);
  // Round-tripping through a day number catches impossible dates like 2025-02-30.
  if (match && fromEpochDay(toEpochDay(value)) === value) {
    return { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };
  }
  throw new CarvedError('INVALID_INPUT', `Invalid calendar date "${value}"; expected YYYY-MM-DD.`);
}

export function formatIsoDate({ year, month, day }: CalendarDate): IsoDate {
  const pad = (n: number, width: number) => String(n).padStart(width, '0');
  return `${pad(year, 4)}-${pad(month, 2)}-${pad(day, 2)}`;
}

/** Days since 1970-01-01. */
export function toEpochDay(date: IsoDate): number {
  const match = ISO_DATE_PATTERN.exec(date);
  if (!match) {
    throw new CarvedError('INVALID_INPUT', `Invalid calendar date "${date}"; expected YYYY-MM-DD.`);
  }
  return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])) / MS_PER_DAY;
}

export function fromEpochDay(epochDay: number): IsoDate {
  return new Date(epochDay * MS_PER_DAY).toISOString().slice(0, 10);
}

export function addDays(date: IsoDate, days: number): IsoDate {
  return fromEpochDay(toEpochDay(date) + days);
}

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function daysInYear(year: number): number {
  return isLeapYear(year) ? 366 : 365;
}

export function startOfYear(year: number): IsoDate {
  return formatIsoDate({ year, month: 1, day: 1 });
}

export function endOfYear(year: number): IsoDate {
  return formatIsoDate({ year, month: 12, day: 31 });
}

/** 1-based day of the year: Jan 1 is 1, Dec 31 is 365 or 366. */
export function dayOfYear(date: IsoDate): number {
  const { year } = parseIsoDate(date);
  return toEpochDay(date) - toEpochDay(startOfYear(year)) + 1;
}

/** Day of the week, 0 = Sunday … 6 = Saturday. */
export function weekday(date: IsoDate): number {
  const shifted = (toEpochDay(date) + EPOCH_WEEKDAY) % DAYS_PER_WEEK;
  return (shifted + DAYS_PER_WEEK) % DAYS_PER_WEEK;
}

/** Earlier of two dates. */
export function minDate(a: IsoDate, b: IsoDate): IsoDate {
  return a <= b ? a : b;
}

/** Calls `visit` for every date from `from` to `to`, inclusive. */
export function forEachDay(from: IsoDate, to: IsoDate, visit: (date: IsoDate) => void): void {
  const last = toEpochDay(to);
  for (let day = toEpochDay(from); day <= last; day++) {
    visit(fromEpochDay(day));
  }
}
