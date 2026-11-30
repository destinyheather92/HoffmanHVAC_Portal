// Scheduling rules: one shared crew calendar (Jacob + Jordan work together).
//
// - Automatic scheduling: Monday–Friday, 9 AM–3 PM business time. Visits must finish by 3 PM.
// - Owners can extend a manual booking through 5 PM, explicitly.
// - 30-minute gap between separate appointments (and around owner time blocks — proposed).
// - Maintenance reserves one hour per system, as one visit.
// - Weekends and closed dates are skipped. Long visits are never split.
// - Nothing is ever double-booked or moved silently: callers get a slot, or a plain reason why not.

import type { ClosedDate, ID, LocalDate, LocalDateTime, Settings, TimeBlock, Visit } from "./types";
import { addDays, fmtDate, fmtDuration, fmtTime, fromMinutes, joinDateTime, splitDateTime, toMinutes, weekday } from "./time";

export type ScheduleRules = Settings["schedule"];

export interface BusyInterval {
  id: ID;
  kind: "visit" | "block";
  date: LocalDate;
  startMin: number;
  endMin: number;
  label: string;
  visitId?: ID;
  blockId?: ID;
}

export interface ScheduleContext {
  rules: ScheduleRules;
  closedDates: ClosedDate[];
  visits: Visit[];
  blocks: TimeBlock[];
  /** Optional labels for messages ("Ellison maintenance"). */
  labelFor?: (visit: Visit) => string;
}

export const SLOT_STEP_MIN = 15;

const roundUp = (min: number, step = SLOT_STEP_MIN) => Math.ceil(min / step) * step;

export function maintenanceMinutes(systemCount: number, minutesPerSystem = 60): number {
  return Math.max(1, systemCount) * minutesPerSystem;
}

export function closedDateFor(ctx: Pick<ScheduleContext, "closedDates">, date: LocalDate): ClosedDate | undefined {
  return ctx.closedDates.find((c) => c.date === date);
}

export function isWorkDay(rules: ScheduleRules, date: LocalDate): boolean {
  return rules.workDays.includes(weekday(date));
}

/** Visit occupancy on a given date (visits never span midnight; they are never split). */
export function visitInterval(v: Visit): { date: LocalDate; startMin: number; endMin: number } | null {
  if (v.status !== "scheduled" && v.status !== "completed") return null;
  if (!v.start) return null;
  const { date, minutes } = splitDateTime(v.start);
  return { date, startMin: minutes, endMin: minutes + v.durationMin };
}

export function busyOn(ctx: ScheduleContext, date: LocalDate, opts: { excludeVisitId?: ID } = {}): BusyInterval[] {
  const out: BusyInterval[] = [];
  for (const v of ctx.visits) {
    if (v.id === opts.excludeVisitId) continue;
    if (v.status !== "scheduled") continue;
    const iv = visitInterval(v);
    if (!iv || iv.date !== date) continue;
    out.push({ id: v.id, kind: "visit", visitId: v.id, date, startMin: iv.startMin, endMin: iv.endMin, label: ctx.labelFor?.(v) ?? "Appointment" });
  }
  for (const b of ctx.blocks) {
    if (b.date !== date) continue;
    const startMin = b.start ? toMinutes(b.start) : 0;
    const endMin = b.end ? toMinutes(b.end) : 24 * 60;
    out.push({ id: b.id, kind: "block", blockId: b.id, date, startMin, endMin, label: b.note || "Unavailable" });
  }
  return out.sort((a, b) => a.startMin - b.startMin);
}

function overlapsWithGap(startMin: number, endMin: number, busy: BusyInterval, gap: number): boolean {
  return startMin < busy.endMin + gap && endMin > busy.startMin - gap;
}

export type SlotResult = { ok: true; start: LocalDateTime } | { ok: false; reason: string };

/**
 * Finds the earliest start at or after `from` where the whole visit fits inside the window
 * (9–3 automatic, or 9–5 when `extended`), keeps the gap from every other appointment/block,
 * and avoids weekends and closed dates.
 */
export function findNextSlot(
  ctx: ScheduleContext,
  req: { from: LocalDateTime; durationMin: number; excludeVisitId?: ID; extended?: boolean; searchDays?: number }
): SlotResult {
  const { rules } = ctx;
  const windowStart = toMinutes(rules.autoStart);
  const windowEnd = toMinutes(req.extended ? rules.extendedEnd : rules.autoEnd);
  const windowLen = windowEnd - windowStart;
  const searchDays = req.searchDays ?? rules.searchDays;

  if (req.durationMin <= 0) return { ok: false, reason: "The visit needs a duration." };
  if (req.durationMin > windowLen) {
    const end = req.extended ? rules.extendedEnd : rules.autoEnd;
    return {
      ok: false,
      reason:
        `A ${fmtDuration(req.durationMin)} visit can't fit between ${fmtTime(rules.autoStart)} and ${fmtTime(end)} on one day, ` +
        `and visits are never split.` +
        (req.extended ? " An owner needs to book it as an explicit exception." : ` An owner can book it manually with extended hours (to ${fmtTime(rules.extendedEnd)}) or as an exception.`),
    };
  }

  const fromParts = splitDateTime(req.from);
  for (let i = 0; i <= searchDays; i++) {
    const date = addDays(fromParts.date, i);
    if (!isWorkDay(rules, date)) continue;
    if (closedDateFor(ctx, date)) continue;

    const earliest = i === 0 ? Math.max(windowStart, roundUp(fromParts.minutes)) : windowStart;
    const busy = busyOn(ctx, date, { excludeVisitId: req.excludeVisitId });
    const candidates = [earliest, ...busy.map((b) => roundUp(b.endMin + rules.gapMin))]
      .filter((c) => c >= earliest)
      .sort((a, b) => a - b);

    for (const c of candidates) {
      const end = c + req.durationMin;
      if (end > windowEnd) continue;
      if (busy.some((b) => overlapsWithGap(c, end, b, rules.gapMin))) continue;
      return { ok: true, start: joinDateTime(date, fromMinutes(c)) };
    }
  }

  return {
    ok: false,
    reason: `No opening in the next ${searchDays} days fits a ${fmtDuration(req.durationMin)} visit with ${rules.gapMin}-minute spacing, working hours and closed dates. Nothing was double-booked.`,
  };
}

export interface BookingIssue {
  code: "weekend" | "closed" | "before-hours" | "extended-hours" | "after-hours" | "overlap" | "gap" | "block" | "past";
  /** "exception" needs an explicit owner override with a note; "extended" needs the extended-hours choice. */
  level: "exception" | "extended";
  message: string;
}

/** Checks a manually chosen time. Returns every rule it breaks, in plain language. */
export function checkBooking(
  ctx: ScheduleContext,
  req: { start: LocalDateTime; durationMin: number; excludeVisitId?: ID; extended?: boolean; nowLocal?: LocalDateTime }
): BookingIssue[] {
  const { rules } = ctx;
  const issues: BookingIssue[] = [];
  const { date, minutes } = splitDateTime(req.start);
  const end = minutes + req.durationMin;

  if (req.nowLocal && req.start < req.nowLocal) issues.push({ code: "past", level: "exception", message: "This time is already in the past." });
  if (!isWorkDay(rules, date)) issues.push({ code: "weekend", level: "exception", message: `${fmtDate(date, { weekday: true })} is not a working day.` });
  const closed = closedDateFor(ctx, date);
  if (closed) issues.push({ code: "closed", level: "exception", message: `${fmtDate(date)} is a closed date: ${closed.label}${closed.sample ? " (sample setting)" : ""}.` });
  if (minutes < toMinutes(rules.autoStart)) issues.push({ code: "before-hours", level: "exception", message: `Starts before ${fmtTime(rules.autoStart)}.` });

  const autoEnd = toMinutes(rules.autoEnd);
  const extEnd = toMinutes(rules.extendedEnd);
  if (end > extEnd) {
    issues.push({ code: "after-hours", level: "exception", message: `Ends at ${fmtTime(fromMinutes(Math.min(end, 1439)))}, after ${fmtTime(rules.extendedEnd)}.` });
  } else if (end > autoEnd) {
    issues.push({
      code: "extended-hours",
      level: req.extended ? "extended" : "exception",
      message: req.extended
        ? `Uses extended hours: ends at ${fmtTime(fromMinutes(end))} (normal end ${fmtTime(rules.autoEnd)}).`
        : `Ends at ${fmtTime(fromMinutes(end))}, after ${fmtTime(rules.autoEnd)}. Turn on extended hours (to ${fmtTime(rules.extendedEnd)}) to allow it.`,
    });
  }

  for (const b of busyOn(ctx, date, { excludeVisitId: req.excludeVisitId })) {
    const overlaps = minutes < b.endMin && end > b.startMin;
    const range = `${fmtTime(fromMinutes(b.startMin))}–${fmtTime(fromMinutes(Math.min(b.endMin, 1439)))}`;
    if (b.kind === "block" && overlapsWithGap(minutes, end, b, rules.gapMin)) {
      issues.push({ code: "block", level: "exception", message: `${overlaps ? "Overlaps" : "Is within 30 minutes of"} unavailable time: ${b.label} (${range}).` });
    } else if (b.kind === "visit" && overlaps) {
      issues.push({ code: "overlap", level: "exception", message: `Overlaps ${b.label} (${range}).` });
    } else if (b.kind === "visit" && overlapsWithGap(minutes, end, b, rules.gapMin)) {
      issues.push({ code: "gap", level: "exception", message: `Less than ${rules.gapMin} minutes from ${b.label} (${range}).` });
    }
  }
  return issues;
}

export function needsOverride(issues: BookingIssue[]): boolean {
  return issues.some((i) => i.level === "exception");
}

export interface ScheduleConflict {
  visitIds: ID[];
  date: LocalDate;
  message: string;
  notes: string[];
}

/** Existing conflicts on the calendar (e.g. bookings an owner made as exceptions). */
export function findConflicts(ctx: ScheduleContext, from: LocalDate, to: LocalDate): ScheduleConflict[] {
  const out: ScheduleConflict[] = [];
  const scheduled = ctx.visits.filter((v) => v.status === "scheduled" && v.start && v.start.slice(0, 10) >= from && v.start.slice(0, 10) <= to);
  const label = (v: Visit) => ctx.labelFor?.(v) ?? "Appointment";
  for (let i = 0; i < scheduled.length; i++) {
    const a = scheduled[i];
    const ia = visitInterval(a)!;
    const closed = closedDateFor(ctx, ia.date);
    if (closed) out.push({ visitIds: [a.id], date: ia.date, message: `${label(a)} is on a closed date (${closed.label}).`, notes: [a.conflictNote].filter(Boolean) as string[] });
    for (let j = i + 1; j < scheduled.length; j++) {
      const b = scheduled[j];
      const ib = visitInterval(b)!;
      if (ia.date !== ib.date) continue;
      const overlap = ia.startMin < ib.endMin && ia.endMin > ib.startMin;
      const tooClose = !overlap && ia.startMin < ib.endMin + ctx.rules.gapMin && ia.endMin > ib.startMin - ctx.rules.gapMin;
      if (overlap || tooClose) {
        out.push({
          visitIds: [a.id, b.id],
          date: ia.date,
          message: overlap ? `${label(a)} overlaps ${label(b)}.` : `${label(a)} and ${label(b)} are less than ${ctx.rules.gapMin} minutes apart.`,
          notes: [a.conflictNote, b.conflictNote].filter(Boolean) as string[],
        });
      }
    }
    for (const blk of ctx.blocks) {
      if (blk.date !== ia.date) continue;
      const bs = blk.start ? toMinutes(blk.start) : 0;
      const be = blk.end ? toMinutes(blk.end) : 1440;
      if (ia.startMin < be && ia.endMin > bs) {
        out.push({ visitIds: [a.id], date: ia.date, message: `${label(a)} overlaps unavailable time: ${blk.note}.`, notes: [a.conflictNote].filter(Boolean) as string[] });
      }
    }
  }
  return out;
}
