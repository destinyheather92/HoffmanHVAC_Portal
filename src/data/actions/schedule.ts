// Appointments on the shared crew schedule. No worker assignment is needed: every scheduled job
// is crew work and shows up for Jordan automatically.

import type { AppState } from "../../domain/state";
import { byId } from "../../domain/state";
import type { ID, Job, JobKind, LocalDate, LocalDateTime, Visit } from "../../domain/types";
import { requireCap } from "../../domain/permissions";
import { checkBooking, findNextSlot, maintenanceMinutes, needsOverride } from "../../domain/scheduling";
import { fmtDate, fmtDateTimeLocal, joinDateTime, toMinutes } from "../../domain/time";
import { deliveriesFor, JOB_KIND_LABEL } from "../../domain/reminders";
import { ActionError, actorId, nextNumber, nowLocal, replace, scheduleContext, today, withActivity, type Ctx } from "./common";

export type When =
  | { mode: "auto"; fromDate?: LocalDate; extended?: boolean }
  | { mode: "manual"; start: LocalDateTime; extended?: boolean; overrideNote?: string }
  | { mode: "unscheduled"; reason?: string };

/** Decide where a visit goes. Never double-books silently: exceptions need an explicit owner note. */
export function placeVisit(state: AppState, visit: Visit, when: When, ctx: Ctx): Visit {
  const sctx = scheduleContext(state);
  const by = actorId(state);
  if (when.mode === "unscheduled") {
    return { ...visit, status: "needs-scheduling", start: undefined, scheduledAt: undefined, override: undefined, needsSchedulingReason: when.reason ?? "Waiting for an owner to pick a time.", history: [...visit.history, { at: ctx.now, by, text: "Moved to Needs scheduling" }] };
  }
  if (when.mode === "auto") {
    const nowL = nowLocal(ctx);
    const target = when.fromDate ?? visit.targetDate ?? today(ctx);
    const fromDT = joinDateTime(target, state.settings.schedule.autoStart);
    const from = fromDT > nowL ? fromDT : nowL;
    const slot = findNextSlot(sctx, { from, durationMin: visit.durationMin, excludeVisitId: visit.id, extended: when.extended });
    if (!slot.ok) {
      return { ...visit, status: "needs-scheduling", start: undefined, scheduledAt: undefined, override: undefined, needsSchedulingReason: slot.reason, history: [...visit.history, { at: ctx.now, by, text: `Couldn't auto-schedule: ${slot.reason}` }] };
    }
    const moved = visit.targetDate && slot.start.slice(0, 10) !== visit.targetDate;
    return {
      ...visit,
      status: "scheduled",
      start: slot.start,
      scheduledAt: ctx.now,
      override: undefined,
      needsSchedulingReason: undefined,
      history: [...visit.history, { at: ctx.now, by, text: `Scheduled for ${fmtDateTimeLocal(slot.start)}${moved ? ` (target ${fmtDate(visit.targetDate!)} wasn't available)` : ""}` }],
    };
  }
  const issues = checkBooking(sctx, { start: when.start, durationMin: visit.durationMin, excludeVisitId: visit.id, extended: when.extended, nowLocal: nowLocal(ctx) });
  if (needsOverride(issues) && !when.overrideNote?.trim()) {
    throw new ActionError("This time breaks a scheduling rule. Pick another time, or book it as an exception with a note.", issues.filter((i) => i.level === "exception").map((i) => i.message));
  }
  return {
    ...visit,
    status: "scheduled",
    start: when.start,
    scheduledAt: ctx.now,
    needsSchedulingReason: undefined,
    conflictNote: when.overrideNote?.trim() || visit.conflictNote,
    override: issues.length ? { by, at: ctx.now, reasons: issues.map((i) => i.message) } : undefined,
    history: [...visit.history, { at: ctx.now, by, text: `Booked for ${fmtDateTimeLocal(when.start)}${issues.length ? ` — owner exception: ${issues.map((i) => i.message).join(" ")}` : ""}` }],
  };
}

export interface AppointmentInput {
  customerId: ID;
  propertyId: ID;
  kind: JobKind;
  title?: string;
  description: string;
  systemIds: ID[];
  durationMin: number;
  when: When;
  teamNote?: string;
}

export function defaultTitle(kind: JobKind, systemCount: number): string {
  if (kind === "maintenance") return `Maintenance · ${systemCount || 1} system${systemCount === 1 ? "" : "s"}`;
  return JOB_KIND_LABEL[kind];
}

export function createAppointment(state: AppState, input: AppointmentInput, ctx: Ctx) {
  requireCap(state, "manage-schedule");
  const property = byId(state.properties, input.propertyId);
  if (!property || property.customerId !== input.customerId) throw new ActionError("Pick a property that belongs to this customer.");
  if (!input.description.trim()) throw new ActionError("Describe what needs doing.");
  const bad = input.systemIds.filter((id) => byId(state.systems, id)?.propertyId !== property.id);
  if (bad.length) throw new ActionError("Selected equipment must be at this property.");
  const durationMin = input.kind === "maintenance" ? maintenanceMinutes(input.systemIds.length, state.settings.schedule.minutesPerSystem) : Math.round(input.durationMin);
  if (!(durationMin > 0)) throw new ActionError("Enter how long the visit takes.");

  const numbered = nextNumber(state, "job");
  const job: Job = {
    id: ctx.id("job"),
    number: numbered.n,
    customerId: input.customerId,
    propertyId: property.id,
    kind: input.kind,
    title: input.title?.trim() || defaultTitle(input.kind, input.systemIds.length),
    description: input.description.trim(),
    systemIds: input.systemIds,
    status: "open",
    billing: "not-ready",
    materials: [],
    teamNote: input.teamNote?.trim() || undefined,
    createdAt: ctx.now,
    createdBy: actorId(state),
  };
  const draft: Visit = { id: ctx.id("vis"), jobId: job.id, status: "needs-scheduling", durationMin, notices: [], history: [{ at: ctx.now, by: actorId(state), text: "Created" }] };
  const base = { ...numbered.state, jobs: [...numbered.state.jobs, job] };
  const visit = placeVisit(base, draft, input.when, ctx);
  let next: AppState = { ...base, visits: [...base.visits, visit] };
  next = withActivity(next, ctx, `created job #${job.number} (${job.title})`, { customerId: job.customerId, jobId: job.id });
  return { state: next, result: { jobId: job.id, visitId: visit.id, status: visit.status, start: visit.start, reason: visit.needsSchedulingReason } };
}

/** Schedule or reschedule an existing visit. Customer/property/agreement details stay untouched. */
export function scheduleVisit(state: AppState, input: { visitId: ID; when: When }, ctx: Ctx) {
  requireCap(state, "manage-schedule");
  const visit = byId(state.visits, input.visitId);
  if (!visit) throw new ActionError("Visit not found.");
  if (visit.status === "completed" || visit.status === "canceled") throw new ActionError("This visit is already closed.");
  const placed = placeVisit(state, visit, input.when, ctx);
  const job = byId(state.jobs, visit.jobId)!;
  let next = { ...state, visits: replace(state.visits, visit.id, placed) };
  next = withActivity(next, ctx, placed.status === "scheduled" ? `scheduled job #${job.number} for ${fmtDateTimeLocal(placed.start)}` : `moved job #${job.number} to Needs scheduling`, { jobId: job.id, customerId: job.customerId });
  return { state: next, result: { status: placed.status, start: placed.start, reason: placed.needsSchedulingReason } };
}

export function setVisitDuration(state: AppState, input: { visitId: ID; durationMin: number }, ctx: Ctx) {
  requireCap(state, "manage-schedule");
  const visit = byId(state.visits, input.visitId);
  if (!visit) throw new ActionError("Visit not found.");
  if (!(input.durationMin > 0)) throw new ActionError("Duration must be more than 0.");
  if (visit.status === "scheduled" && visit.start) {
    const issues = checkBooking(scheduleContext(state), { start: visit.start, durationMin: input.durationMin, excludeVisitId: visit.id, extended: true });
    if (needsOverride(issues)) throw new ActionError("The longer visit no longer fits at its current time. Reschedule it instead.", issues.map((i) => i.message));
  }
  return { ...state, visits: replace(state.visits, visit.id, { durationMin: Math.round(input.durationMin), history: [...visit.history, { at: ctx.now, by: actorId(state), text: `Duration set to ${input.durationMin} min` }] }) };
}

export function cancelVisit(state: AppState, input: { visitId: ID; reason: string }, ctx: Ctx) {
  requireCap(state, "manage-schedule");
  const visit = byId(state.visits, input.visitId);
  if (!visit) throw new ActionError("Visit not found.");
  const job = byId(state.jobs, visit.jobId)!;
  if (job.agreement) throw new ActionError("Included agreement visits can't be canceled here, so they're never lost by accident. Move it to Needs scheduling instead.");
  if (!input.reason.trim()) throw new ActionError("Add a short reason for canceling.");
  let next: AppState = {
    ...state,
    visits: replace(state.visits, visit.id, { status: "canceled", canceledAt: ctx.now, cancelReason: input.reason.trim(), history: [...visit.history, { at: ctx.now, by: actorId(state), text: `Canceled: ${input.reason.trim()}` }] }),
  };
  next = withActivity(next, ctx, `canceled the appointment for job #${job.number}`, { jobId: job.id, customerId: job.customerId });
  return next;
}

export function setVisitNote(state: AppState, input: { visitId: ID; note: string }) {
  requireCap(state, "manage-schedule");
  return { ...state, visits: replace(state.visits, input.visitId, { conflictNote: input.note.trim() || undefined }) };
}

/** Tell the customer about a delay or arrival window. The stored appointment time does not change. */
export function sendDelayNotice(state: AppState, input: { visitId: ID; text: string }, ctx: Ctx) {
  requireCap(state, "view-messages");
  const visit = byId(state.visits, input.visitId);
  if (!visit?.start) throw new ActionError("Visit not found.");
  if (!input.text.trim()) throw new ActionError("Write the message to send.");
  const job = byId(state.jobs, visit.jobId)!;
  const customer = byId(state.customers, job.customerId)!;
  const by = actorId(state);
  const notes = deliveriesFor(state, { kind: "customer", id: customer.id, name: customer.name }, { kind: "delay-notice", subject: "Update about your Hoffman HVAC appointment", body: input.text.trim(), link: `/portal/${customer.portalToken}/appointments` }, ctx.now, ctx.id);
  return {
    ...state,
    visits: replace(state.visits, visit.id, { notices: [...visit.notices, { at: ctx.now, text: input.text.trim(), by }] }),
    notifications: [...notes, ...state.notifications],
  };
}

export function addBlock(state: AppState, input: { date: LocalDate; start?: string; end?: string; note: string }, ctx: Ctx) {
  requireCap(state, "manage-schedule");
  if (!input.note.trim()) throw new ActionError("Add a note, e.g. “Supply house pickup”.");
  if ((input.start && !input.end) || (!input.start && input.end)) throw new ActionError("Enter both start and end times, or leave both empty for all day.");
  if (input.start && input.end && toMinutes(input.end) <= toMinutes(input.start)) throw new ActionError("End time must be after start time.");
  const block = { id: ctx.id("blk"), date: input.date, start: input.start || undefined, end: input.end || undefined, note: input.note.trim(), createdBy: actorId(state) };
  return { state: { ...state, blocks: [...state.blocks, block] }, result: { blockId: block.id } };
}

export function removeBlock(state: AppState, input: { blockId: ID }) {
  requireCap(state, "manage-schedule");
  return { ...state, blocks: state.blocks.filter((b) => b.id !== input.blockId) };
}

export function addClosedDate(state: AppState, input: { date: LocalDate; label: string }, ctx: Ctx) {
  requireCap(state, "manage-settings");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date)) throw new ActionError("Pick a date.");
  if (state.closedDates.some((c) => c.date === input.date)) throw new ActionError("That date is already closed.");
  const affected = state.visits.filter((v) => v.status === "scheduled" && v.start?.startsWith(input.date)).map((v) => v.id);
  const next = { ...state, closedDates: [...state.closedDates, { id: ctx.id("cls"), date: input.date, label: input.label.trim() || "Closed", sample: false }].sort((a, b) => a.date.localeCompare(b.date)) };
  // Existing appointments on that date are NOT moved silently; they show as conflicts to resolve.
  return { state: next, result: { affectedVisitIds: affected } };
}

export function removeClosedDate(state: AppState, input: { id: ID }) {
  requireCap(state, "manage-settings");
  return { ...state, closedDates: state.closedDates.filter((c) => c.id !== input.id) };
}
