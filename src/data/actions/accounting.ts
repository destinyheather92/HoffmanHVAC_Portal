// Accounting sync bookkeeping: what reached QuickBooks, what failed, and the owner's setup.
//
// The sync runner (src/integrations/quickbooks.ts) sends one record at a time and reports each
// outcome through these actions. Outcome actions need no staff permission: like a verified payment
// event, they run on the system's behalf. Setup, retry and "handled by hand" are owner-only.

import type { AppState } from "../../domain/state";
import type { AccountingSetup, AccountingState, Instant, StripePayout, SyncIssue, SyncLogEntry } from "../../domain/types";
import { requireCap } from "../../domain/permissions";
import { simulatedAccounting, SIMULATED_COMPANY, SYNC_RETRY_MS, type SyncOp } from "../../domain/accounting";
import { fmtMoney } from "../../domain/money";
import { ActionError, today, type Ctx } from "./common";

const LOG_LIMIT = 200;

function withLog(a: AccountingState, entry: SyncLogEntry): AccountingState {
  return { ...a, log: [entry, ...a.log].slice(0, LOG_LIMIT) };
}

function upsertIssue(issues: SyncIssue[], issue: SyncIssue): SyncIssue[] {
  return [...issues.filter((i) => i.key !== issue.key), issue];
}

export interface SyncSuccessInput {
  op: Pick<SyncOp, "key" | "kind" | "action" | "label" | "hash" | "expectTotalCents" | "note">;
  remoteId: string;
  syncToken: string;
  /** Total QuickBooks calculated (invoices). */
  remoteTotalCents?: number;
  matchedExisting?: boolean;
  /** Which QuickBooks company the runner was talking to; stale results from another company are ignored. */
  companyId: string;
}

export function recordSyncSuccess(state: AppState, input: SyncSuccessInput, ctx: Ctx) {
  let a = state.accounting;
  if (a.companyId !== input.companyId) return state;
  const { op } = input;
  a = {
    ...a,
    lastRunAt: ctx.now,
    links: {
      ...a.links,
      [op.key]: {
        remoteId: input.remoteId,
        syncToken: input.syncToken,
        hash: op.hash,
        syncedAt: ctx.now,
        label: op.label,
        voided: op.action === "void" || undefined,
        matchedExisting: input.matchedExisting || a.links[op.key]?.matchedExisting || undefined,
      },
    },
    issues: a.issues.filter((i) => i.key !== op.key),
  };
  const outcome: SyncLogEntry["outcome"] = input.matchedExisting ? "linked" : op.action === "create" ? "created" : op.action === "update" ? "updated" : "voided";
  a = withLog(a, { id: ctx.id("sync"), at: ctx.now, key: op.key, label: op.label, outcome, remoteId: input.remoteId, message: input.matchedExisting ? "Matched an existing QuickBooks customer with the same name and email" : undefined });

  const checkKey = `check:${op.key}`;
  if (op.expectTotalCents !== undefined && input.remoteTotalCents !== undefined && input.remoteTotalCents !== op.expectTotalCents) {
    a = { ...a, issues: upsertIssue(a.issues, { key: checkKey, label: op.label, kind: "check", at: ctx.now, attempts: 1, message: `QuickBooks shows a total of ${fmtMoney(input.remoteTotalCents)}, but the app's total is ${fmtMoney(op.expectTotalCents)}. This is usually the sales tax setup in QuickBooks. Check the invoice there.` }) };
  } else if (op.note) {
    a = { ...a, issues: upsertIssue(a.issues, { key: checkKey, label: op.label, kind: "check", at: ctx.now, attempts: 1, message: op.note }) };
  } else if (op.expectTotalCents !== undefined) {
    a = { ...a, issues: a.issues.filter((i) => i.key !== checkKey) };
  }
  return { ...state, accounting: a };
}

export function recordSyncFailure(state: AppState, input: { key: string; label: string; message: string; transient: boolean; companyId: string }, ctx: Ctx) {
  let a = state.accounting;
  if (a.companyId !== input.companyId) return state;
  const prev = a.issues.find((i) => i.key === input.key);
  const retryAt: Instant | undefined = input.transient ? new Date(Date.parse(ctx.now) + SYNC_RETRY_MS).toISOString() : undefined;
  a = { ...a, lastRunAt: ctx.now, issues: upsertIssue(a.issues, { key: input.key, label: input.label, kind: "error", message: input.message, at: ctx.now, attempts: (prev?.attempts ?? 0) + 1, retryAt }) };
  a = withLog(a, { id: ctx.id("sync"), at: ctx.now, key: input.key, label: input.label, outcome: "failed", message: input.message });
  return { ...state, accounting: a };
}

/** Owner: try a failed record again (or every failed record). */
export function retrySync(state: AppState, input: { key?: string }) {
  requireCap(state, "manage-settings");
  const a = state.accounting;
  return { ...state, accounting: { ...a, issues: a.issues.filter((i) => i.kind !== "error" || (input.key !== undefined && i.key !== input.key)) } };
}

/** Owner: acknowledge a "check" note. */
export function dismissSyncIssue(state: AppState, input: { key: string }) {
  requireCap(state, "manage-settings");
  const a = state.accounting;
  return { ...state, accounting: { ...a, issues: a.issues.filter((i) => i.key !== input.key) } };
}

/** Owner: this record was entered in QuickBooks by hand, so the app should never send it. */
export function markSyncHandled(state: AppState, input: { key: string; label: string }, ctx: Ctx) {
  requireCap(state, "manage-settings");
  let a = state.accounting;
  a = {
    ...a,
    links: { ...a.links, [input.key]: { remoteId: a.links[input.key]?.remoteId ?? "", syncToken: a.links[input.key]?.syncToken ?? "", hash: "", syncedAt: ctx.now, label: input.label, skipped: true } },
    issues: a.issues.filter((i) => i.key !== input.key),
  };
  a = withLog(a, { id: ctx.id("sync"), at: ctx.now, key: input.key, label: input.label, outcome: "skipped", message: "Marked as handled in QuickBooks by hand" });
  return { ...state, accounting: a };
}

type SetupPatch = Partial<Omit<AccountingSetup, "items" | "accounts">> & { items?: AccountingSetup["items"]; accounts?: AccountingSetup["accounts"] };

/** Owner: change what is synced (on/off, start date, items and accounts). */
export function updateAccountingSetup(state: AppState, input: { patch: SetupPatch }) {
  requireCap(state, "manage-settings");
  const a = state.accounting;
  const setup: AccountingSetup = {
    ...a.setup,
    ...input.patch,
    items: input.patch.items ? { ...input.patch.items } : a.setup.items,
    accounts: input.patch.accounts ? { ...input.patch.accounts } : a.setup.accounts,
  };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(setup.startDate)) throw new ActionError("Choose a sync start date.");
  if (setup.enabled && !setup.items.service) throw new ActionError("Choose the QuickBooks product/service for labor and service lines first.");
  return { ...state, accounting: { ...a, setup } };
}

/**
 * Owner: sync to a QuickBooks company. Switching companies forgets the previous company's links
 * (they mean nothing in another company); returning to the same company keeps them.
 */
export function selectAccountingCompany(state: AppState, input: { companyId: string; companyName: string; environment: AccountingState["environment"]; setup: AccountingSetup }) {
  requireCap(state, "manage-settings");
  if (input.companyId === SIMULATED_COMPANY) return { ...state, accounting: simulatedAccounting() };
  if (input.setup.enabled && !input.setup.items.service) throw new ActionError("Choose the QuickBooks product/service for labor and service lines first.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.setup.startDate)) throw new ActionError("Choose a sync start date.");
  const same = state.accounting.companyId === input.companyId;
  const prev = state.accounting;
  return {
    ...state,
    accounting: {
      ...(same ? prev : { links: {}, issues: [], log: [], payouts: [] }),
      companyId: input.companyId,
      companyName: input.companyName,
      environment: input.environment,
      setup: input.setup,
    } as AccountingState,
  };
}

/** Stripe payouts the server reported (merged by ID). */
export function recordPayouts(state: AppState, input: { payouts: StripePayout[] }) {
  const a = state.accounting;
  const known = new Set(a.payouts.map((p) => p.id));
  const fresh = input.payouts.filter((p) => !known.has(p.id));
  if (!fresh.length) return state;
  return { ...state, accounting: { ...a, payouts: [...a.payouts, ...fresh] } };
}

/** After "Reset demo" while a real company is connected: keep the company and setup, start fresh from today, paused. */
export function carryAccountingAfterReset(prev: AccountingState, ctx: Ctx): AccountingState {
  if (prev.companyId === SIMULATED_COMPANY) return simulatedAccounting();
  return { companyId: prev.companyId, companyName: prev.companyName, environment: prev.environment, setup: { ...prev.setup, enabled: false, startDate: today(ctx) }, links: {}, issues: [], log: [], payouts: [] };
}
