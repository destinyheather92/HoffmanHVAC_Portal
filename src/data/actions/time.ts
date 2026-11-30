// Clock in/out, job timers, corrections, and the simulated location feed.

import type { AppState } from "../../domain/state";
import { byId } from "../../domain/state";
import type { ID, Instant, LocationFix, LocationState } from "../../domain/types";
import { requireCap, staffUser } from "../../domain/permissions";
import * as T from "../../domain/timeclock";
import { matchJob, type JobPlace } from "../../domain/location";
import { fmtInstant, localDateOf } from "../../domain/time";
import { ActionError, replace, withActivity, type Ctx } from "./common";

function wrap<T>(fn: () => T): T {
  try {
    return fn();
  } catch (e) {
    if (e instanceof T.TimeRuleError) throw new ActionError(e.message);
    throw e;
  }
}

function me(state: AppState) {
  const user = staffUser(state);
  if (!user?.fieldWorker) throw new ActionError("Only field workers clock in.");
  return user;
}

function setLocation(state: AppState, userId: ID, patch: Partial<LocationState> | null): AppState {
  const exists = state.locations.some((l) => l.userId === userId);
  const cleared: LocationState = { userId };
  const list = exists ? state.locations.map((l) => (l.userId === userId ? (patch === null ? cleared : { ...l, ...patch }) : l)) : [...state.locations, patch === null ? cleared : { userId, ...patch }];
  return { ...state, locations: list };
}

export function clockIn(state: AppState, _input: Record<string, never>, ctx: Ctx) {
  const user = me(state);
  const shifts = wrap(() => T.clockIn(state.shifts, user.id, ctx.now, ctx.id("sh")));
  let next = { ...state, shifts };
  next = setLocation(next, user.id, null);
  return withActivity(next, ctx, `clocked in`, {});
}

/** Clocking out ends any running job timer and stops location collection. */
export function clockOut(state: AppState, _input: Record<string, never>, ctx: Ctx) {
  const user = me(state);
  const r = wrap(() => T.clockOut(state.shifts, state.jobTime, user.id, ctx.now));
  let next = { ...state, shifts: r.shifts, jobTime: r.entries };
  next = setLocation(next, user.id, null);
  return withActivity(next, ctx, `clocked out`, {});
}

/** The worker enters when they actually stopped work on a shift they forgot to close. Owners review it. */
export function reportForgottenClockOut(state: AppState, input: { shiftId: ID; endAt: Instant }, ctx: Ctx) {
  const user = me(state);
  const shift = byId(state.shifts, input.shiftId);
  if (!shift || shift.userId !== user.id || shift.endAt) throw new ActionError("Open shift not found.");
  if (input.endAt <= shift.startAt || input.endAt > ctx.now) throw new ActionError("Pick a time after the clock-in and not in the future.");
  let shifts = wrap(() => T.correctShift(state.shifts, { shiftId: shift.id, endAt: input.endAt, by: user.id, at: ctx.now, reason: `Forgot to clock out (entered by ${user.name.split(" ")[0]})` }));
  shifts = shifts.map((s) => (s.id === shift.id ? { ...s, needsReview: `${user.name.split(" ")[0]} entered this clock-out after the fact.` } : s));
  const updated = byId(shifts, shift.id)!;
  let next = { ...state, shifts, jobTime: T.clampEntriesToShift(state.jobTime, updated) };
  next = setLocation(next, user.id, null);
  return withActivity(next, ctx, `entered a forgotten clock-out (${fmtInstant(input.endAt)}) for owner review`, {});
}

export function startJobTimer(state: AppState, input: { jobId: ID }, ctx: Ctx) {
  const user = me(state);
  if (!byId(state.jobs, input.jobId)) throw new ActionError("Job not found.");
  const jobTime = wrap(() => T.startJobTimer(state.shifts, state.jobTime, { userId: user.id, jobId: input.jobId, at: ctx.now, source: "manual", id: ctx.id("jt") }));
  return setLocation({ ...state, jobTime }, user.id, { pendingChoice: undefined });
}

/** Ends job time only. The workday keeps running. */
export function stopJobTimer(state: AppState, _input: Record<string, never>, ctx: Ctx) {
  const user = me(state);
  return { ...state, jobTime: T.stopJobTimer(state.jobTime, user.id, ctx.now) };
}

export function correctShift(state: AppState, input: { shiftId: ID; startAt?: Instant; endAt?: Instant; reason: string }, ctx: Ctx) {
  const owner = requireCap(state, "edit-time");
  const shifts = wrap(() => T.correctShift(state.shifts, { ...input, by: owner.id, at: ctx.now }));
  const shift = byId(shifts, input.shiftId)!;
  let next: AppState = { ...state, shifts, jobTime: T.clampEntriesToShift(state.jobTime, shift) };
  if (shift.endAt) next = setLocation(next, shift.userId, null);
  const who = byId(state.users, shift.userId)?.name ?? "someone";
  return withActivity(next, ctx, `corrected ${who}'s shift: ${input.reason.trim()}`, {});
}

export function approveShiftReview(state: AppState, input: { shiftId: ID }) {
  requireCap(state, "edit-time");
  return { ...state, shifts: replace(state.shifts, input.shiftId, { needsReview: undefined }) };
}

export function reassignJobTime(state: AppState, input: { entryId: ID; jobId: ID; reason: string }, ctx: Ctx) {
  const owner = requireCap(state, "edit-time");
  const e = byId(state.jobTime, input.entryId);
  if (!e) throw new ActionError("Time entry not found.");
  if (!input.reason.trim()) throw new ActionError("Add a reason.");
  return { ...state, jobTime: replace(state.jobTime, e.id, { jobId: input.jobId, edits: [...e.edits, { at: ctx.now, by: owner.id, field: "job" as const, from: e.jobId, to: input.jobId, reason: input.reason.trim() }] }) };
}

// ---------------------------------------------------------------------------
// Simulated location (demo only: stands in for a phone's location while clocked in)
// ---------------------------------------------------------------------------
export function todaysJobPlaces(state: AppState, now: Instant): JobPlace[] {
  const today = localDateOf(now);
  const ids = new Set<ID>();
  for (const v of state.visits) if (v.status === "scheduled" && v.start?.startsWith(today)) ids.add(v.jobId);
  for (const j of state.jobs) if (j.status === "in-progress") ids.add(j.id);
  return [...ids].map((id) => {
    const job = byId(state.jobs, id)!;
    return { jobId: id, geo: byId(state.properties, job.propertyId)!.geo };
  });
}

export type SimLocation =
  | { mode: "arrive"; jobId: ID }
  | { mode: "leave" }
  | { mode: "unavailable" }
  | { mode: "imprecise"; jobIds: ID[] };

export function simulateLocation(state: AppState, input: { userId: ID; sim: SimLocation }, ctx: Ctx) {
  const user = byId(state.users, input.userId);
  if (!user?.fieldWorker) throw new ActionError("Not a field worker.");
  if (!T.openShiftFor(state.shifts, user.id)) {
    throw new ActionError(`Not collected: ${user.name.split(" ")[0]} is clocked out. Location is only collected during the workday.`);
  }
  const places = todaysJobPlaces(state, ctx.now);
  const sim = input.sim;
  let next = state;
  let outcome = "";

  if (sim.mode === "unavailable") {
    next = setLocation(next, user.id, { unavailableSince: ctx.now, pendingChoice: { at: ctx.now, jobIds: places.map((p) => p.jobId), reason: "Location unavailable. Choose the job you're at." } });
    return { state: next, result: { outcome: "Location unavailable — asked to pick the job manually." } };
  }

  let fix: LocationFix;
  if (sim.mode === "arrive") {
    const job = byId(state.jobs, sim.jobId);
    const geo = job && byId(state.properties, job.propertyId)?.geo;
    if (!geo) throw new ActionError("Job not found.");
    fix = { at: ctx.now, lat: geo.lat + 0.00008, lng: geo.lng - 0.00006, accuracyM: 12 };
  } else if (sim.mode === "imprecise") {
    const pts = sim.jobIds.map((id) => byId(state.properties, byId(state.jobs, id)!.propertyId)!.geo);
    const lat = pts.reduce((a, p) => a + p.lat, 0) / pts.length;
    const lng = pts.reduce((a, p) => a + p.lng, 0) / pts.length;
    fix = { at: ctx.now, lat, lng, accuracyM: 900 };
  } else {
    const last = state.locations.find((l) => l.userId === user.id)?.last;
    fix = { at: ctx.now, lat: (last?.lat ?? 33.99) + 0.014, lng: (last?.lng ?? -81.03) + 0.011, accuracyM: 15 };
  }

  next = setLocation(next, user.id, { last: fix, unavailableSince: undefined, pendingChoice: undefined });
  const running = T.openJobEntryFor(next.jobTime, user.id);
  const match = matchJob(fix, places);

  if (sim.mode === "leave") {
    if (running) {
      next = { ...next, jobTime: T.stopJobTimer(next.jobTime, user.id, ctx.now) };
      outcome = "Left the property — job time stopped. Still clocked in (driving time counts in the workday).";
    } else outcome = "Moving — no job matched. Still clocked in.";
  } else if (match.kind === "match") {
    next = { ...next, jobTime: T.startJobTimer(next.shifts, next.jobTime, { userId: user.id, jobId: match.jobId, at: ctx.now, source: "location", id: ctx.id("jt") }) };
    outcome = `Arrived — time now counts toward job #${byId(state.jobs, match.jobId)!.number}.`;
  } else if (match.kind === "ambiguous") {
    next = setLocation(next, user.id, { pendingChoice: { at: ctx.now, jobIds: match.jobIds, reason: `${match.reason} Choose the job you're at.` } });
    outcome = `Couldn't tell which job: ${match.reason}`;
  } else {
    outcome = "No job at this location.";
  }
  return { state: next, result: { outcome } };
}

/** Manual selection when GPS is unavailable, imprecise or matches several jobs. */
export function chooseLocationJob(state: AppState, input: { userId: ID; jobId: ID }, ctx: Ctx) {
  const actor = staffUser(state);
  if (!actor || (actor.id !== input.userId && actor.role !== "owner")) throw new ActionError("Only the worker or an owner can choose this.");
  const jobTime = wrap(() => T.startJobTimer(state.shifts, state.jobTime, { userId: input.userId, jobId: input.jobId, at: ctx.now, source: "manual", id: ctx.id("jt") }));
  return setLocation({ ...state, jobTime }, input.userId, { pendingChoice: undefined });
}
