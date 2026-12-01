import { parseIsoDate, type IsoDate } from '@carved/core';

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;
const WEEKDAYS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const;
const SHORT_MONTH_LENGTH = 3;
const THOUSANDS = /\B(?=(\d{3})+(?!\d))/g;

// Formatting is hand-rolled rather than locale-based so output is identical on every runtime.

/** 12345 → "12,345". */
export function formatCount(value: number): string {
  return String(Math.round(value)).replace(THOUSANDS, ',');
}

/** 1-based month → "March". */
export function monthName(month: number): string {
  return MONTHS[month - 1] ?? '';
}

/** 0 = Sunday → "Sunday". */
export function weekdayName(weekday: number): string {
  return WEEKDAYS[weekday] ?? '';
}

/** "2025-03-05" → "Mar 5". */
export function shortDate(date: IsoDate): string {
  const { month, day } = parseIsoDate(date);
  return `${monthName(month).slice(0, SHORT_MONTH_LENGTH)} ${day}`;
}

/** "1 day" / "12 days". */
export function plural(count: number, noun: string): string {
  return `${formatCount(count)} ${noun}${count === 1 ? '' : 's'}`;
}
