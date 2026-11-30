// The QuickBooks sync runner: takes the next record from planSync(), sends it, records the
// outcome, and repeats. Two transports share it:
// - simulated: a pretend QuickBooks company (no accounts needed), so the demo shows the workflow;
// - server: the integration server, which signs in to the real (sandbox or live) company.

import type { AppState } from "../domain/state";
import type { Instant } from "../domain/types";
import { planSync, SIMULATED_COMPANY, type QboPayload } from "../domain/accounting";
import { recordSyncFailure, recordSyncSuccess } from "../data/actions/accounting";
import type { Action } from "../data/dispatch";
import { api, ApiError, type QboCustomerMatch, type QboWriteRequest, type QboWriteResult } from "./api";

export interface QuickBooksTransport {
  /** Which company results belong to (results for another company are ignored). */
  readonly companyId: string;
  findCustomer(displayName: string): Promise<QboCustomerMatch | null>;
  write(req: QboWriteRequest): Promise<QboWriteResult>;
}

export class SyncError extends Error {
  transient: boolean;
  constructor(message: string, transient: boolean) {
    super(message);
    this.transient = transient;
  }
}

function toSyncError(e: unknown): SyncError {
  if (e instanceof SyncError) return e;
  if (e instanceof ApiError) return new SyncError(e.message, e.transient);
  return new SyncError(e instanceof Error ? e.message : "Unexpected sync error.", true);
}

// ---------------------------------------------------------------------------
// Simulated company
// ---------------------------------------------------------------------------
let rejectNext = false;
/** Demo control: the simulated company rejects the next record, to show "Needs attention". */
export function rejectNextSimulatedRecord() {
  rejectNext = true;
}

function invoiceTotalCents(payload: QboPayload): number {
  const lines = (payload.Line as { Amount?: number }[] | undefined) ?? [];
  const tax = (payload.TxnTaxDetail as { TotalTax?: number } | undefined)?.TotalTax ?? 0;
  return Math.round(lines.reduce((s, l) => s + (l.Amount ?? 0), 0) * 100 + tax * 100);
}

export function simulatedTransport(getState: () => AppState): QuickBooksTransport {
  return {
    companyId: SIMULATED_COMPANY,
    async findCustomer() {
      return null;
    },
    async write(req) {
      if (rejectNext) {
        rejectNext = false;
        throw new SyncError("QuickBooks rejected this record (simulated): a required field is missing. Press Retry to send it again.", false);
      }
      if (req.action !== "create") return { id: req.id ?? "0", syncToken: String(Number(req.syncToken ?? "0") + 1), totalCents: req.entity === "Invoice" && req.action === "update" ? invoiceTotalCents(req.payload) : undefined };
      const used = Object.values(getState().accounting.links).map((l) => Number(l.remoteId) || 0);
      const id = String(Math.max(100, ...used) + 1);
      return { id, syncToken: "0", totalCents: req.entity === "Invoice" ? invoiceTotalCents(req.payload) : undefined };
    },
  };
}

export function serverTransport(companyId: string): QuickBooksTransport {
  return {
    companyId,
    findCustomer: (displayName) => api.quickbooks.findCustomer(displayName),
    write: (req) => api.quickbooks.write(req),
  };
}

// ---------------------------------------------------------------------------
// Runner
// ---------------------------------------------------------------------------
export interface SyncRunDeps {
  getState: () => AppState;
  now: () => Instant;
  transport: QuickBooksTransport;
  /** Applies an outcome action to the app's records. */
  record: <P, R>(action: Action<P, R>, payload: P) => R;
  maxOps?: number;
}

export interface SyncRunResult {
  sent: number;
  failed: number;
  /** Set when a connection problem stopped the run early. */
  stopped?: string;
}

export async function runAccountingSync(d: SyncRunDeps): Promise<SyncRunResult> {
  const tried = new Set<string>();
  const companyId = d.transport.companyId;
  let sent = 0;
  let failed = 0;
  while (sent + failed < (d.maxOps ?? 100)) {
    const state = d.getState();
    if (state.accounting.companyId !== companyId || !state.accounting.setup.enabled) break;
    const op = planSync(state, d.now()).ops.find((o) => !tried.has(`${o.key}|${o.action}|${o.hash}`));
    if (!op) break;
    tried.add(`${op.key}|${op.action}|${op.hash}`);
    try {
      let matched: QboCustomerMatch | null = null;
      let payload = op.payload;
      if (op.match) {
        // Reuse a customer that's already in QuickBooks (same name, and same email when both have one).
        const m = await d.transport.findCustomer(op.match.displayName);
        if (m) {
          const linkedToOther = Object.entries(state.accounting.links).some(([k, l]) => k !== op.key && k.startsWith("customer:") && !l.skipped && l.remoteId === m.id);
          const sameEmail = !op.match.email || !m.email || m.email.trim().toLowerCase() === op.match.email.trim().toLowerCase();
          if (!linkedToOther && sameEmail) matched = m;
          else payload = { ...payload, DisplayName: op.match.fallbackName };
        }
      }
      const write = (p: typeof payload) => d.transport.write({ entity: op.entity, action: op.action, payload: p, id: op.link?.remoteId, syncToken: op.link?.syncToken });
      let res: QboWriteResult | { id: string; syncToken: string };
      if (matched) res = { id: matched.id, syncToken: matched.syncToken };
      else {
        try {
          res = await write(payload);
        } catch (e) {
          // QuickBooks names must be unique across customers, vendors and employees: a vendor with
          // the same name blocks the customer, so try once more with the name + city.
          if (!(op.match && payload.DisplayName !== op.match.fallbackName && /duplicate name/i.test(e instanceof Error ? e.message : ""))) throw e;
          res = await write({ ...payload, DisplayName: op.match.fallbackName });
        }
      }
      d.record(recordSyncSuccess, {
        op: { key: op.key, kind: op.kind, action: op.action, label: op.label, hash: op.hash, expectTotalCents: op.expectTotalCents, note: op.note },
        remoteId: res.id,
        syncToken: res.syncToken,
        remoteTotalCents: "totalCents" in res ? res.totalCents : undefined,
        matchedExisting: !!matched,
        companyId,
      });
      sent++;
    } catch (e) {
      const err = toSyncError(e);
      d.record(recordSyncFailure, { key: op.key, label: op.label, message: err.message, transient: err.transient, companyId });
      failed++;
      // A connection problem affects every record: stop and let the automatic retry pick it up.
      if (err.transient) return { sent, failed, stopped: err.message };
    }
  }
  return { sent, failed };
}
