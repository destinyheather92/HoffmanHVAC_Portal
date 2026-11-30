// Runs an action against a state at a given time, then brings reminders up to date.
// Shared by the browser store, the seed builder and the tests.

import type { AppState } from "../domain/state";
import { syncReminders } from "../domain/reminders";
import type { ActionOutput, Ctx } from "./actions/common";

export type Action<P, R> = (state: AppState, payload: P, ctx: Ctx) => ActionOutput<R>;

export function isOutput<R>(x: ActionOutput<R>): x is { state: AppState; result: R } {
  return typeof x === "object" && x !== null && "state" in x && "result" in x;
}

export function businessNow(state: AppState, realNowMs: number): string {
  return new Date(realNowMs + state.clockOffsetMs).toISOString();
}

export function dispatch<P, R>(state: AppState, action: Action<P, R>, payload: P, opts: { realNowMs: number; id: (p: string) => string; nowOverride?: string }): { state: AppState; result: R | undefined } {
  const ctx: Ctx = { now: opts.nowOverride ?? businessNow(state, opts.realNowMs), id: opts.id };
  const out = action(state, payload, ctx);
  let next = isOutput(out) ? out.state : out;
  const result = isOutput(out) ? out.result : undefined;
  // The clock may have moved (advanceClock) — reconcile reminders at the new "now".
  const after = opts.nowOverride ?? businessNow(next, opts.realNowMs);
  next = syncReminders(next, after, opts.id);
  return { state: next, result };
}
