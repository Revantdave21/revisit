/**
 * Local calendar-day helpers for Revisit.
 *
 * Every date id is a local `YYYY-MM-DD` string. All arithmetic goes through
 * local Date getters/setters — never `toISOString()` — so a "day" always means
 * the user's local calendar day, even across DST transitions.
 */

const WEEKDAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const WEEKDAYS_LONG = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const;
const MONTHS_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;
const MONTHS_LONG = [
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

function pad2(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}

/** Format a Date as a local `YYYY-MM-DD` id. */
export function toDateId(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

/** Today's local date id from an optional clock. */
export function todayId(now: Date = new Date()): string {
  return toDateId(now);
}

/** Parse a local `YYYY-MM-DD` id into local midnight. */
export function parseDateId(id: string): Date {
  const [year, month, day] = id.split('-').map(Number);
  return new Date(year, month - 1, day);
}

/** Return the local date id `days` days after `id` (negative goes back). */
export function addDays(id: string, days: number): string {
  const date = parseDateId(id);
  date.setDate(date.getDate() + days);
  return toDateId(date);
}

/** Signed whole-day difference: `to − from`, in local calendar days. */
export function diffDays(fromId: string, toId: string): number {
  const from = parseDateId(fromId).getTime();
  const to = parseDateId(toId).getTime();
  return Math.round((to - from) / 86_400_000);
}

/** Day of week for a date id: 0 = Sunday … 6 = Saturday. */
export function dayOfWeek(id: string): number {
  return parseDateId(id).getDay();
}

/**
 * Next study day on or after `id`.
 *
 * `studyDays` holds JS day numbers (0 = Sunday). An empty list means every
 * day is a study day. With `includeSelf` the returned day may be `id` itself
 * when it is already a study day.
 */
export function nextStudyDay(id: string, studyDays: number[], includeSelf = false): string {
  const allowed = new Set(
    studyDays.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6),
  );
  if (allowed.size === 0) {
    return includeSelf ? id : addDays(id, 1);
  }
  const startOffset = includeSelf ? 0 : 1;
  for (let offset = startOffset; offset < startOffset + 7; offset += 1) {
    const candidate = addDays(id, offset);
    if (allowed.has(dayOfWeek(candidate))) return candidate;
  }
  return includeSelf ? id : addDays(id, 1);
}

/**
 * Short human date. Relative to `today`: 'Today', 'Tomorrow', 'Yesterday';
 * otherwise e.g. 'Mon, 12 Jan'.
 */
export function formatShortDate(id: string, today: string = todayId()): string {
  if (id === today) return 'Today';
  if (id === addDays(today, 1)) return 'Tomorrow';
  if (id === addDays(today, -1)) return 'Yesterday';
  const date = parseDateId(id);
  return `${WEEKDAYS_SHORT[date.getDay()]}, ${date.getDate()} ${MONTHS_SHORT[date.getMonth()]}`;
}

/** Long human date, e.g. 'Monday, 12 January 2026'. */
export function formatLongDate(id: string): string {
  const date = parseDateId(id);
  return `${WEEKDAYS_LONG[date.getDay()]}, ${date.getDate()} ${MONTHS_LONG[date.getMonth()]} ${date.getFullYear()}`;
}

/** Local date id of the first day of the week containing `id`. */
export function startOfWeek(id: string, weekStartsOn = 1): string {
  const first = ((weekStartsOn % 7) + 7) % 7;
  const diff = (dayOfWeek(id) - first + 7) % 7;
  return addDays(id, -diff);
}

/** Seven consecutive local date ids for the week containing `id`. */
export function getWeekDays(id: string, weekStartsOn = 1): string[] {
  const start = startOfWeek(id, weekStartsOn);
  return Array.from({ length: 7 }, (_, index) => addDays(start, index));
}

/** Human duration from minutes: '45m', '1h 20m', '2h'. */
export function formatMinutes(total: number): string {
  const rounded = Math.round(total);
  if (!Number.isFinite(rounded) || rounded <= 0) return '0m';
  const hours = Math.floor(rounded / 60);
  const minutes = rounded % 60;
  if (hours === 0) return `${minutes}m`;
  if (minutes === 0) return `${hours}h`;
  return `${hours}h ${minutes}m`;
}

/** 12-hour clock label from minutes after local midnight: '9:00 AM'. */
export function formatTime(minutesFromMidnight: number): string {
  const rounded = Math.round(minutesFromMidnight);
  const dayMinutes = ((rounded % 1440) + 1440) % 1440;
  const hours24 = Math.floor(dayMinutes / 60);
  const minutes = dayMinutes % 60;
  const suffix = hours24 >= 12 ? 'PM' : 'AM';
  const hours12 = hours24 % 12 === 0 ? 12 : hours24 % 12;
  return `${hours12}:${pad2(minutes)} ${suffix}`;
}

/** Parse a 24-hour `HH:MM` clock string into minutes after midnight. */
export function timeStringToMinutes(value: string): number {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) return 0;
  return Number(match[1]) * 60 + Number(match[2]);
}

export interface MonthGridCell {
  dateId: string;
  day: number;
  inMonth: boolean;
}

/**
 * Six Monday-first weeks (42 cells) covering `monthIndex` (0 = January) of
 * `year`, including leading/trailing days from adjacent months.
 */
export function monthGrid(year: number, monthIndex: number): MonthGridCell[] {
  const firstOfMonth = new Date(year, monthIndex, 1);
  const offset = (firstOfMonth.getDay() + 6) % 7; // Monday = 0
  const startId = toDateId(new Date(year, monthIndex, 1 - offset));
  return Array.from({ length: 42 }, (_, index) => {
    const date = parseDateId(addDays(startId, index));
    const inMonth = date.getFullYear() === year && date.getMonth() === monthIndex;
    return { dateId: toDateId(date), day: date.getDate(), inMonth };
  });
}
