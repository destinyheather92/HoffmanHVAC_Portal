// Calendar and time-zone helpers.
//
// Business rules run on wall-clock time in the business time zone (America/New_York) no matter
// where the browser is. `LocalDate`/`LocalDateTime` strings are pure calendar values; we only
// convert to real instants (for "24 hours before", "now", elapsed time) through the zone rules
// below, so daylight-saving changes are handled correctly.

import type { Instant, LocalDate, LocalDateTime } from "./types";

export const BUSINESS_TZ = "America/New_York";

const pad = (n: number) => String(n).padStart(2, "0");

// ---------------------------------------------------------------------------
// Pure calendar math (no time zone involved)
// ---------------------------------------------------------------------------
export function parseDate(d: LocalDate): { y: number; m: number; day: number } {
  const [y, m, day] = d.slice(0, 10).split("-").map(Number);
  return { y, m, day };
}

export function makeDate(y: number, m: number, day: number): LocalDate {
  return `${y}-${pad(m)}-${pad(day)}`;
}

export function daysInMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export function addDays(d: LocalDate, n: number): LocalDate {
  const { y, m, day } = parseDate(d);
  const t = new Date(Date.UTC(y, m - 1, day + n));
  return makeDate(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
}

/**
 * Calendar-month arithmetic with month-end handling: Aug 31 + 6 months = Feb 28 (Feb 29 in a
 * leap year), never "180 days later".
 */
export function addMonths(d: LocalDate, n: number): LocalDate {
  const { y, m, day } = parseDate(d);
  const total = y * 12 + (m - 1) + n;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  return makeDate(ny, nm, Math.min(day, daysInMonth(ny, nm)));
}

export function diffDays(later: LocalDate, earlier: LocalDate): number {
  const a = parseDate(later);
  const b = parseDate(earlier);
  return Math.round((Date.UTC(a.y, a.m - 1, a.day) - Date.UTC(b.y, b.m - 1, b.day)) / 86400000);
}

/** 0 = Sunday … 6 = Saturday */
export function weekday(d: LocalDate): number {
  const { y, m, day } = parseDate(d);
  return new Date(Date.UTC(y, m - 1, day)).getUTCDay();
}

export function isWeekend(d: LocalDate): boolean {
  const w = weekday(d);
  return w === 0 || w === 6;
}

/** Monday of the week containing `d`. */
export function startOfWeek(d: LocalDate): LocalDate {
  return addDays(d, -((weekday(d) + 6) % 7));
}

export function endOfMonth(d: LocalDate): LocalDate {
  const { y, m } = parseDate(d);
  return makeDate(y, m, daysInMonth(y, m));
}

/** "HH:MM" → minutes after midnight */
export function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + (m || 0);
}

/** minutes after midnight → "HH:MM" */
export function fromMinutes(min: number): string {
  return `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;
}

export function joinDateTime(date: LocalDate, hhmm: string): LocalDateTime {
  return `${date}T${hhmm}`;
}

export function splitDateTime(dt: LocalDateTime): { date: LocalDate; time: string; minutes: number } {
  const date = dt.slice(0, 10);
  const time = dt.slice(11, 16);
  return { date, time, minutes: toMinutes(time) };
}

export function addMinutesLocal(dt: LocalDateTime, minutes: number): LocalDateTime {
  const { date, minutes: m } = splitDateTime(dt);
  const total = m + minutes;
  const dayShift = Math.floor(total / 1440);
  const rest = ((total % 1440) + 1440) % 1440;
  return joinDateTime(addDays(date, dayShift), fromMinutes(rest));
}

// ---------------------------------------------------------------------------
// Time-zone conversion
// ---------------------------------------------------------------------------
const formatterCache = new Map<string, Intl.DateTimeFormat>();
function partsFormatter(tz: string) {
  let f = formatterCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    formatterCache.set(tz, f);
  }
  return f;
}

function wallClockParts(ms: number, tz: string) {
  const parts = partsFormatter(tz).formatToParts(new Date(ms));
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return { y: get("year"), m: get("month"), d: get("day"), h: get("hour") % 24, mi: get("minute"), s: get("second") };
}

/** Offset of the zone from UTC at an instant, in ms (e.g. -5h for EST). */
function zoneOffsetMs(ms: number, tz: string): number {
  const p = wallClockParts(ms, tz);
  const asUTC = Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi, p.s);
  return asUTC - Math.floor(ms / 1000) * 1000;
}

/** Business-local wall-clock time → real instant (ms). */
export function localToMs(dt: LocalDateTime, tz = BUSINESS_TZ): number {
  const { date, minutes } = splitDateTime(dt);
  const { y, m, day } = parseDate(date);
  const guess = Date.UTC(y, m - 1, day, Math.floor(minutes / 60), minutes % 60);
  let result = guess - zoneOffsetMs(guess, tz);
  // Re-check at the result: handles instants on the other side of a DST change.
  const second = guess - zoneOffsetMs(result, tz);
  if (second !== result) result = second;
  return result;
}

export function localToInstant(dt: LocalDateTime, tz = BUSINESS_TZ): Instant {
  return new Date(localToMs(dt, tz)).toISOString();
}

/** Real instant → business-local date/time. */
export function toLocal(at: Instant | number, tz = BUSINESS_TZ): { date: LocalDate; time: string; dateTime: LocalDateTime; minutes: number } {
  const ms = typeof at === "number" ? at : Date.parse(at);
  const p = wallClockParts(ms, tz);
  const date = makeDate(p.y, p.m, p.d);
  const time = `${pad(p.h)}:${pad(p.mi)}`;
  return { date, time, dateTime: `${date}T${time}`, minutes: p.h * 60 + p.mi };
}

export function localDateOf(at: Instant | number, tz = BUSINESS_TZ): LocalDate {
  return toLocal(at, tz).date;
}

export function addMs(at: Instant, ms: number): Instant {
  return new Date(Date.parse(at) + ms).toISOString();
}

export const HOUR = 3600_000;
export const MINUTE = 60_000;
export const DAY = 86_400_000;

// ---------------------------------------------------------------------------
// Formatting (always in business time)
// ---------------------------------------------------------------------------
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const WEEKDAYS_LONG = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export function fmtDate(d: LocalDate | undefined, opts: { year?: boolean; weekday?: boolean; long?: boolean } = {}): string {
  if (!d) return "—";
  const { y, m, day } = parseDate(d);
  const month = opts.long ? MONTHS_LONG[m - 1] : MONTHS[m - 1];
  const wd = opts.weekday ? `${(opts.long ? WEEKDAYS_LONG : WEEKDAYS)[weekday(d)]}, ` : "";
  return `${wd}${month} ${day}${opts.year ? `, ${y}` : ""}`;
}

export function fmtTime(hhmm: string): string {
  const mins = toMinutes(hhmm);
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  const suffix = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 || 12;
  return m === 0 ? `${h12} ${suffix}` : `${h12}:${pad(m)} ${suffix}`;
}

export function fmtDateTimeLocal(dt: LocalDateTime | undefined, opts: { year?: boolean; weekday?: boolean } = { weekday: true }): string {
  if (!dt) return "—";
  const { date, time } = splitDateTime(dt);
  return `${fmtDate(date, opts)} · ${fmtTime(time)}`;
}

export function fmtRange(start: LocalDateTime, durationMin: number): string {
  const end = addMinutesLocal(start, durationMin);
  return `${fmtTime(splitDateTime(start).time)}–${fmtTime(splitDateTime(end).time)}`;
}

export function fmtInstant(at: Instant | undefined, opts: { year?: boolean; weekday?: boolean } = {}): string {
  if (!at) return "—";
  const l = toLocal(at);
  return `${fmtDate(l.date, opts)}, ${fmtTime(l.time)}`;
}

export function fmtDuration(min: number): string {
  const total = Math.max(0, Math.round(min));
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h === 0) return `${m} min`;
  if (m === 0) return `${h} hr${h === 1 ? "" : "s"}`;
  return `${h} hr ${m} min`;
}

/** Decimal hours "7.5 h" for timesheets. */
export function fmtHours(ms: number): string {
  const h = ms / HOUR;
  return `${h.toFixed(h >= 10 ? 1 : 2).replace(/\.?0+$/, "") || "0"} h`;
}

/** "3 min ago", "2 hr ago", "yesterday" */
export function fmtAgo(at: Instant, now: Instant): string {
  const diff = Date.parse(now) - Date.parse(at);
  if (diff < 45_000) return "just now";
  const min = Math.round(diff / MINUTE);
  if (min < 60) return `${min} min ago`;
  const hr = Math.round(diff / HOUR);
  if (hr < 24) return `${hr} hr ago`;
  const days = Math.round(diff / DAY);
  return days === 1 ? "yesterday" : `${days} days ago`;
}

export function relativeDay(d: LocalDate, today: LocalDate): string {
  const n = diffDays(d, today);
  if (n === 0) return "Today";
  if (n === 1) return "Tomorrow";
  if (n === -1) return "Yesterday";
  if (n > 1 && n < 7) return WEEKDAYS_LONG[weekday(d)];
  return n > 0 ? `In ${n} days` : `${-n} days ago`;
}

export function weekdayName(d: LocalDate, long = false): string {
  return (long ? WEEKDAYS_LONG : WEEKDAYS)[weekday(d)];
}
