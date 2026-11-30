// Shared plumbing for actions.
//
// Every action is a pure function `(state, payload, ctx) => state | { state, result }`.
// Screens call them through the DemoProvider; a production backend would expose the same
// operations as API endpoints and run them against the database.

import type { AppState, ActivityEntry } from "../../domain/state";
import { byId } from "../../domain/state";
import type { ID, Instant, LocalDate, LocalDateTime, Visit } from "../../domain/types";
import { localDateOf, toLocal } from "../../domain/time";
import type { ScheduleContext } from "../../domain/scheduling";
import { visitLabel } from "../../domain/reminders";

export interface Ctx {
  now: Instant;
  id: (prefix: string) => ID;
}

export type ActionOutput<R = undefined> = AppState | { state: AppState; result: R };

export class ActionError extends Error {
  details: string[];
  constructor(message: string, details: string[] = []) {
    super(message);
    this.details = details;
  }
}

export const today = (ctx: Ctx): LocalDate => localDateOf(ctx.now);
export const nowLocal = (ctx: Ctx): LocalDateTime => toLocal(ctx.now).dateTime;

export function replace<T extends { id: ID }>(list: T[], id: ID, patch: Partial<T> | ((x: T) => T)): T[] {
  return list.map((x) => (x.id === id ? (typeof patch === "function" ? patch(x) : { ...x, ...patch }) : x));
}

export function actorId(state: AppState): ID {
  return state.session.kind === "staff" ? state.session.userId : `customer:${state.session.customerId}`;
}

export function actorName(state: AppState, id: ID): string {
  if (id === "system") return "Payment provider (verified)";
  if (id.startsWith("customer:")) return byId(state.customers, id.slice(9))?.name ?? "Customer";
  return byId(state.users, id)?.name ?? "Someone";
}

export function withActivity(state: AppState, ctx: Ctx, text: string, refs: ActivityEntry["refs"] = {}): AppState {
  return { ...state, activity: [{ id: ctx.id("act"), at: ctx.now, by: actorId(state), text, refs }, ...state.activity].slice(0, 400) };
}

export function scheduleContext(state: AppState): ScheduleContext {
  return {
    rules: state.settings.schedule,
    closedDates: state.closedDates,
    visits: state.visits,
    blocks: state.blocks,
    labelFor: (v: Visit) => visitLabel(state, v),
  };
}

export function nextNumber(state: AppState, key: keyof AppState["counters"]): { state: AppState; n: number } {
  const n = state.counters[key] + 1;
  return { state: { ...state, counters: { ...state.counters, [key]: n } }, n };
}

export function requireCustomerSession(state: AppState, customerId: ID) {
  if (state.session.kind !== "customer" || state.session.customerId !== customerId) {
    throw new ActionError("Only the customer can do this from their portal.");
  }
}
