// Workday shifts and job time.
//
// - One open shift per person. No break button.
// - Paid workday time (shift) is tracked separately from job-attributed time. Driving and
//   between-job time stays in the workday total.
// - One running job timer per person: starting another ends the previous one at the same instant,
//   so job timers never overlap. Ending a job timer never clocks anyone out.
// - Owner corrections keep who changed what, when, and why.

import type { ID, Instant, JobTimeEntry, LocalDate, Shift, TimeEdit } from "./types";
import { addDays, localToMs, startOfWeek, toLocal } from "./time";

export class TimeRuleError extends Error {}

export function openShiftFor(shifts: Shift[], userId: ID): Shift | undefined {
  return shifts.find((s) => s.userId === userId && !s.endAt);
}

export function openJobEntryFor(entries: JobTimeEntry[], userId: ID): JobTimeEntry | undefined {
  return entries.find((e) => e.userId === userId && !e.endAt);
}

export function clockIn(shifts: Shift[], userId: ID, at: Instant, id: ID): Shift[] {
  const open = openShiftFor(shifts, userId);
  if (open) throw new TimeRuleError("Already clocked in. A second open shift isn't allowed.");
  const last = shifts.filter((s) => s.userId === userId && s.endAt).sort((a, b) => b.endAt!.localeCompare(a.endAt!))[0];
  if (last && last.endAt! > at) throw new TimeRuleError("This clock-in would overlap an earlier shift.");
  return [...shifts, { id, userId, startAt: at, edits: [] }];
}

export function clockOut(shifts: Shift[], entries: JobTimeEntry[], userId: ID, at: Instant): { shifts: Shift[]; entries: JobTimeEntry[] } {
  const open = openShiftFor(shifts, userId);
  if (!open) throw new TimeRuleError("Not clocked in.");
  if (at < open.startAt) throw new TimeRuleError("Clock-out can't be before clock-in.");
  return {
    shifts: shifts.map((s) => (s.id === open.id ? { ...s, endAt: at } : s)),
    entries: entries.map((e) => (e.userId === userId && !e.endAt ? { ...e, endAt: at } : e)),
  };
}

export function startJobTimer(
  shifts: Shift[],
  entries: JobTimeEntry[],
  input: { userId: ID; jobId: ID; at: Instant; source: JobTimeEntry["source"]; id: ID }
): JobTimeEntry[] {
  const shift = openShiftFor(shifts, input.userId);
  if (!shift) throw new TimeRuleError("Clock in first. Job time is only recorded during a workday.");
  const running = openJobEntryFor(entries, input.userId);
  if (running && running.jobId === input.jobId) return entries; // already timing this job
  const closed = running ? entries.map((e) => (e.id === running.id ? { ...e, endAt: input.at } : e)) : entries;
  return [...closed, { id: input.id, userId: input.userId, shiftId: shift.id, jobId: input.jobId, startAt: input.at, source: input.source, edits: [] }];
}

export function stopJobTimer(entries: JobTimeEntry[], userId: ID, at: Instant): JobTimeEntry[] {
  return entries.map((e) => (e.userId === userId && !e.endAt ? { ...e, endAt: at } : e));
}

/** Owner correction of a shift's start/end. Reason required; overlap with the person's other shifts is refused. */
export function correctShift(
  shifts: Shift[],
  input: { shiftId: ID; startAt?: Instant; endAt?: Instant; by: ID; at: Instant; reason: string }
): Shift[] {
  const shift = shifts.find((s) => s.id === input.shiftId);
  if (!shift) throw new TimeRuleError("Shift not found.");
  if (!input.reason.trim()) throw new TimeRuleError("Add a reason for the correction.");
  const startAt = input.startAt ?? shift.startAt;
  const endAt = input.endAt ?? shift.endAt;
  if (endAt && endAt <= startAt) throw new TimeRuleError("End time must be after start time.");
  for (const other of shifts) {
    if (other.id === shift.id || other.userId !== shift.userId) continue;
    const oEnd = other.endAt ?? "9999";
    const mEnd = endAt ?? "9999";
    if (startAt < oEnd && mEnd > other.startAt) throw new TimeRuleError("That would overlap another shift for the same person.");
  }
  const edits: TimeEdit[] = [...shift.edits];
  if (input.startAt && input.startAt !== shift.startAt) edits.push({ at: input.at, by: input.by, field: "start", from: shift.startAt, to: input.startAt, reason: input.reason.trim() });
  if (input.endAt && input.endAt !== shift.endAt) edits.push({ at: input.at, by: input.by, field: "end", from: shift.endAt, to: input.endAt, reason: input.reason.trim() });
  return shifts.map((s) => (s.id === shift.id ? { ...s, startAt, endAt, edits, needsReview: undefined } : s));
}

/** Clamp job entries to a corrected shift so job time never exceeds the workday. */
export function clampEntriesToShift(entries: JobTimeEntry[], shift: Shift): JobTimeEntry[] {
  return entries.map((e) => {
    if (e.shiftId !== shift.id) return e;
    let { startAt, endAt } = e;
    if (startAt < shift.startAt) startAt = shift.startAt;
    if (shift.endAt && (!endAt || endAt > shift.endAt)) endAt = shift.endAt;
    if (endAt && endAt < startAt) endAt = startAt;
    return startAt === e.startAt && endAt === e.endAt ? e : { ...e, startAt, endAt };
  });
}

// ---------------------------------------------------------------------------
// Totals
// ---------------------------------------------------------------------------
function overlapMs(start: Instant, end: Instant | undefined, now: Instant, fromMs: number, toMs: number): number {
  const s = Math.max(Date.parse(start), fromMs);
  const e = Math.min(Date.parse(end ?? now), toMs, Date.parse(now));
  return Math.max(0, e - s);
}

export function dayRangeMs(date: LocalDate): [number, number] {
  return [localToMs(`${date}T00:00`), localToMs(`${addDays(date, 1)}T00:00`)];
}

export function workedMs(shifts: Shift[], userId: ID, fromMs: number, toMs: number, now: Instant): number {
  return shifts.filter((s) => s.userId === userId).reduce((sum, s) => sum + overlapMs(s.startAt, s.endAt, now, fromMs, toMs), 0);
}

export function jobMs(entries: JobTimeEntry[], filter: { userId?: ID; jobId?: ID }, fromMs: number, toMs: number, now: Instant): number {
  return entries
    .filter((e) => (!filter.userId || e.userId === filter.userId) && (!filter.jobId || e.jobId === filter.jobId))
    .reduce((sum, e) => sum + overlapMs(e.startAt, e.endAt, now, fromMs, toMs), 0);
}

export interface DayTotal {
  date: LocalDate;
  workedMs: number;
  jobMs: number;
}

/** Monday–Sunday breakdown of the week containing `date`, for one person. */
export function weekTotals(shifts: Shift[], entries: JobTimeEntry[], userId: ID, date: LocalDate, now: Instant): { days: DayTotal[]; workedMs: number; jobMs: number } {
  const monday = startOfWeek(date);
  const days: DayTotal[] = [];
  for (let i = 0; i < 7; i++) {
    const d = addDays(monday, i);
    const [from, to] = dayRangeMs(d);
    days.push({ date: d, workedMs: workedMs(shifts, userId, from, to, now), jobMs: jobMs(entries, { userId }, from, to, now) });
  }
  return { days, workedMs: days.reduce((a, d) => a + d.workedMs, 0), jobMs: days.reduce((a, d) => a + d.jobMs, 0) };
}

/** A shift still open from an earlier day is probably a forgotten clock-out. */
export function isLikelyForgotten(shift: Shift, now: Instant): boolean {
  return !shift.endAt && toLocal(shift.startAt).date < toLocal(now).date;
}
