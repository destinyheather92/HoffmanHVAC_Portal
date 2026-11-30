// Accounting sync with QuickBooks Online: pure rules for what belongs in QuickBooks, in what
// shape, and what still has to be sent. No network code here (see src/integrations/).
//
// The app is the source of truth. QuickBooks receives a copy of:
// - customers (only those with a synced invoice or payment, matched to an existing QuickBooks
//   customer by name and email before a new one is created),
// - issued invoices (never drafts), voided there when voided here,
// - confirmed payments, applied to their invoice. A deposit is recorded as a customer credit and
//   applied to the job's final invoice once that invoice exists,
// - Stripe processing fees (an expense paid from the Stripe clearing account),
// - Stripe payouts (a transfer from Stripe clearing to the business bank account).
// Records dated before the sync start date are never sent, so history that is already in
// QuickBooks (from Jobber or entered by hand) isn't duplicated.

import type { AppState } from "./state";
import { byId } from "./state";
import type { AccountingState, Cents, Customer, ID, Instant, Invoice, Payment, QboRef, SyncIssue, SyncLink, SyncRecordKind } from "./types";
import { computeTotals, lineTotal, PAYMENT_METHOD_LABEL } from "./billing";
import { fmtMoney } from "./money";
import { fmtDate } from "./time";

export type QboEntity = "Customer" | "Invoice" | "Payment" | "Purchase" | "Transfer";
export type QboPayload = Record<string, unknown>;

export interface SyncOp {
  key: string;
  kind: SyncRecordKind;
  action: "create" | "update" | "void";
  entity: QboEntity;
  label: string;
  payload: QboPayload;
  hash: string;
  link?: SyncLink;
  /** Customer creates: look for an existing QuickBooks customer with this name first. */
  match?: { displayName: string; email?: string; fallbackName: string };
  /** Invoices: the total the app expects QuickBooks to show (catches sales-tax differences). */
  expectTotalCents?: Cents;
  /** Raised as a "check" after a successful create (something a person should finish in QuickBooks). */
  note?: string;
}

export interface SyncPlan {
  /** Ready to send now, in dependency order: customers, invoices, payments, fees, payouts. */
  ops: SyncOp[];
  /** Records that will send once something they depend on is in QuickBooks. */
  waiting: Record<string, string>;
}

/** Retry connection problems after this long. */
export const SYNC_RETRY_MS = 5 * 60_000;

export const SIMULATED_COMPANY = "simulated";

/** The demo's pretend QuickBooks company: set up and syncing, so the workflow is visible without accounts. */
export function simulatedAccounting(): AccountingState {
  return {
    companyId: SIMULATED_COMPANY,
    companyName: "Simulated QuickBooks company",
    environment: "simulated",
    setup: {
      enabled: true,
      startDate: "2000-01-01",
      items: {
        service: { id: "1", name: "Services" },
        material: { id: "2", name: "Materials" },
        agreement: { id: "3", name: "Maintenance agreements" },
      },
      accounts: {
        stripeClearing: { id: "91", name: "Stripe Clearing" },
        stripeFees: { id: "92", name: "Stripe Fees" },
        payoutBank: { id: "93", name: "Business Checking" },
      },
    },
    links: {},
    issues: [],
    log: [],
    payouts: [],
  };
}

export function setupReady(a: AccountingState): boolean {
  return !!a.setup.items.service && /^\d{4}-\d{2}-\d{2}$/.test(a.setup.startDate);
}

export function invoiceInScope(a: AccountingState, inv: Invoice): boolean {
  return inv.status !== "draft" && !!inv.issuedOn && inv.issuedOn >= a.setup.startDate;
}

export function paymentInScope(a: AccountingState, p: Payment): boolean {
  return p.receivedOn >= a.setup.startDate;
}

export function blockingIssue(a: AccountingState, key: string, now: Instant): SyncIssue | undefined {
  const issue = a.issues.find((i) => i.key === key && i.kind === "error");
  return issue && (!issue.retryAt || issue.retryAt > now) ? issue : undefined;
}

// ---------------------------------------------------------------------------
// Payloads (QuickBooks Online Accounting API, minor version 75). Money is dollars there.
// ---------------------------------------------------------------------------
const dollars = (c: Cents): number => c / 100;

/** QuickBooks reserves ":" for sub-customers and rejects tabs/newlines in names. */
export function qboName(name: string): string {
  return name.replace(/[:\t\r\n]+/g, " - ").replace(/\s+/g, " ").trim().slice(0, 100) || "Customer";
}

export function customerPayload(c: Customer): QboPayload {
  const a = c.billing.address;
  return {
    DisplayName: qboName(c.name),
    CompanyName: c.kind === "commercial" ? qboName(c.name) : undefined,
    PrimaryEmailAddr: c.billing.email ? { Address: c.billing.email } : undefined,
    PrimaryPhone: c.billing.phone ? { FreeFormNumber: c.billing.phone } : undefined,
    BillAddr: { Line1: a.line1, Line2: a.line2 || undefined, City: a.city, CountrySubDivisionCode: a.state, PostalCode: a.zip },
  };
}

function itemFor(state: AppState, inv: Invoice, line: Invoice["lineItems"][number]): QboRef {
  const items = state.accounting.setup.items;
  const service = items.service!;
  if (inv.kind === "agreement" || line.source === "agreement") return items.agreement ?? service;
  const kind = (line.catalogItemId && byId(state.catalog, line.catalogItemId)?.kind) || (line.source === "material" ? "material" : "service");
  return kind === "material" ? items.material ?? service : service;
}

export function invoicePayload(state: AppState, inv: Invoice, customerRemoteId: string): QboPayload {
  const customer = byId(state.customers, inv.customerId);
  const property = byId(state.properties, inv.propertyId);
  const job = inv.jobId ? byId(state.jobs, inv.jobId) : undefined;
  const totals = computeTotals(inv.lineItems, inv.taxRatePct);
  const taxed = totals.taxCents > 0;
  return {
    CustomerRef: { value: customerRemoteId },
    DocNumber: inv.number.slice(0, 21),
    TxnDate: inv.issuedOn,
    DueDate: inv.dueOn ?? inv.issuedOn,
    Line: inv.lineItems.map((l) => ({
      DetailType: "SalesItemLineDetail",
      Amount: dollars(l.billable ? lineTotal(l) : 0),
      Description: `${l.billable ? "" : "Included: "}${l.description}`.slice(0, 4000),
      SalesItemLineDetail: {
        ItemRef: { value: itemFor(state, inv, l).id },
        Qty: l.quantity,
        UnitPrice: dollars(l.billable ? l.unitPriceCents : 0),
        TaxCodeRef: taxed ? { value: l.billable && l.taxable ? "TAX" : "NON" } : undefined,
      },
    })),
    // The app's tax amount is sent as an override; the returned total is checked against the app's.
    TxnTaxDetail: taxed ? { TotalTax: dollars(totals.taxCents) } : undefined,
    CustomerMemo: inv.note ? { value: inv.note.slice(0, 1000) } : undefined,
    BillEmail: customer?.billing.email ? { Address: customer.billing.email } : undefined,
    PrivateNote: [`Hoffman HVAC app ${inv.kind} invoice ${inv.number}`, job ? `job #${job.number}` : "", property ? `service address ${property.address.line1}, ${property.address.city}` : ""].filter(Boolean).join(" · "),
  };
}

/** Where a payment is applied in QuickBooks: its invoice, or for a deposit the job's final invoice. */
function appliedInvoice(state: AppState, p: Payment): Invoice | undefined {
  if (p.target.kind === "invoice") return byId(state.invoices, p.target.invoiceId);
  const { jobId } = p.target;
  return state.invoices.find((i) => i.jobId === jobId && i.status === "sent");
}

export function paymentMemo(state: AppState, p: Payment, invoice?: Invoice): string {
  const parts = [`${PAYMENT_METHOD_LABEL[p.method]}${p.checkNumber ? ` #${p.checkNumber}` : ""}`];
  const pr = p.provider;
  if (pr) {
    parts.push(pr.provider === "stripe" ? `Stripe payment ${pr.paymentIntentId ?? pr.checkoutSessionId ?? ""}`.trim() : `Simulated payment ${pr.paymentIntentId ?? ""}`.trim());
    if (pr.chargeId) parts.push(`charge ${pr.chargeId}`);
    if (pr.methodLabel) parts.push(pr.methodLabel);
  } else if (p.reference) parts.push(p.reference);
  if (p.target.kind === "deposit") parts.push(`deposit for quote ${byId(state.quotes, p.target.quoteId)?.number ?? ""}`.trim());
  else if (invoice) parts.push(`for invoice ${invoice.number}`);
  parts.push("from Hoffman HVAC app");
  return parts.join(" · ").slice(0, 4000);
}

export function paymentPayload(state: AppState, p: Payment, customerRemoteId: string, invoiceRemoteId?: string): QboPayload {
  const clearing = state.accounting.setup.accounts.stripeClearing;
  return {
    CustomerRef: { value: customerRemoteId },
    TotalAmt: dollars(p.amountCents),
    TxnDate: p.receivedOn,
    PaymentRefNum: p.checkNumber ? p.checkNumber.slice(0, 21) : undefined,
    // Online money lands in Stripe first; cash/check/Venmo go to Undeposited Funds (QuickBooks' default).
    DepositToAccountRef: p.source === "online" && clearing ? { value: clearing.id } : undefined,
    PrivateNote: paymentMemo(state, p, appliedInvoice(state, p)),
    Line: invoiceRemoteId ? [{ Amount: dollars(p.amountCents), LinkedTxn: [{ TxnId: invoiceRemoteId, TxnType: "Invoice" }] }] : undefined,
  };
}

export function feePayload(state: AppState, p: Payment): QboPayload {
  const { stripeClearing, stripeFees } = state.accounting.setup.accounts;
  const inv = appliedInvoice(state, p);
  return {
    PaymentType: "Cash",
    AccountRef: { value: stripeClearing!.id },
    TxnDate: p.receivedOn,
    PrivateNote: `Stripe fee for payment ${p.provider?.paymentIntentId ?? ""}${inv ? ` (invoice ${inv.number})` : ""} · from Hoffman HVAC app`,
    Line: [{ DetailType: "AccountBasedExpenseLineDetail", Amount: dollars(p.provider!.feeCents!), Description: "Stripe processing fee", AccountBasedExpenseLineDetail: { AccountRef: { value: stripeFees!.id } } }],
  };
}

export function payoutPayload(state: AppState, payout: AccountingState["payouts"][number]): QboPayload {
  const { stripeClearing, payoutBank } = state.accounting.setup.accounts;
  return {
    FromAccountRef: { value: stripeClearing!.id },
    ToAccountRef: { value: payoutBank!.id },
    Amount: dollars(payout.amountCents),
    TxnDate: payout.arrivalDate,
    PrivateNote: `Stripe payout ${payout.id} · from Hoffman HVAC app`,
  };
}

// ---------------------------------------------------------------------------
// Fingerprints: the same record always produces the same payload, so a changed fingerprint
// reliably means "QuickBooks needs an update".
// ---------------------------------------------------------------------------
function stable(v: unknown): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v) ?? "null";
  if (Array.isArray(v)) return `[${v.map(stable).join(",")}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${stable(o[k])}`).join(",")}}`;
}

export function fingerprint(v: unknown): string {
  const s = stable(v);
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

/** Remove undefined fields so the JSON sent to QuickBooks is clean. */
export function compact<T>(v: T): T {
  if (Array.isArray(v)) return v.map(compact) as T;
  if (v && typeof v === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) if (x !== undefined) out[k] = compact(x);
    return out as T;
  }
  return v;
}

// ---------------------------------------------------------------------------
// Planning
// ---------------------------------------------------------------------------
export function planSync(state: AppState, now: Instant): SyncPlan {
  const a = state.accounting;
  const ops: SyncOp[] = [];
  const waiting: Record<string, string> = {};
  if (!setupReady(a)) return { ops, waiting };
  const links = a.links;
  const live = (key: string) => {
    const l = links[key];
    return l && !l.skipped && !l.voided ? l : undefined;
  };
  const blocked = (key: string) => !!blockingIssue(a, key, now);
  const op = (o: Omit<SyncOp, "hash"> & { hash?: string }) => {
    const payload = compact(o.payload);
    ops.push({ ...o, payload, hash: o.hash ?? fingerprint(payload) });
  };
  const changed = (link: SyncLink | undefined, payload: QboPayload) => !link || link.hash !== fingerprint(compact(payload));

  const invoices = state.invoices.filter((i) => invoiceInScope(a, i));
  const payments = state.payments.filter((p) => paymentInScope(a, p));

  // Customers: only the ones QuickBooks needs (plus already-linked ones, to keep them current).
  const needed = new Set<ID>();
  for (const i of invoices) if (i.status !== "void") needed.add(i.customerId);
  for (const p of payments) if (!p.voided) needed.add(p.customerId);
  for (const key of Object.keys(links)) if (key.startsWith("customer:") && !links[key].skipped) needed.add(key.slice("customer:".length));
  for (const c of state.customers) {
    if (!needed.has(c.id)) continue;
    const key = `customer:${c.id}`;
    const link = links[key];
    if (link?.skipped || blocked(key)) continue;
    const payload = customerPayload(c);
    if (!changed(link, payload)) continue;
    op({
      key,
      kind: "customer",
      action: link ? "update" : "create",
      entity: "Customer",
      label: `Customer · ${c.name}`,
      payload,
      link,
      match: link ? undefined : { displayName: payload.DisplayName as string, email: c.billing.email || undefined, fallbackName: qboName(`${c.name} (${c.billing.address.city || c.billing.email})`) },
    });
  }

  for (const inv of invoices) {
    const key = `invoice:${inv.id}`;
    const link = links[key];
    if (link?.skipped || blocked(key)) continue;
    const label = `Invoice ${inv.number} · ${byId(state.customers, inv.customerId)?.name ?? "customer"}`;
    if (inv.status === "void") {
      if (link && !link.voided) op({ key, kind: "invoice", action: "void", entity: "Invoice", label, payload: {}, hash: link.hash, link });
      continue;
    }
    if (link?.voided) continue;
    const cust = live(`customer:${inv.customerId}`);
    if (!cust) {
      waiting[key] = "Waiting for the customer to reach QuickBooks";
      continue;
    }
    const payload = invoicePayload(state, inv, cust.remoteId);
    if (!changed(link, payload)) continue;
    op({ key, kind: "invoice", action: link ? "update" : "create", entity: "Invoice", label, payload, link, expectTotalCents: computeTotals(inv.lineItems, inv.taxRatePct).totalCents });
  }

  for (const p of payments) {
    const key = `payment:${p.id}`;
    const link = links[key];
    if (link?.skipped || blocked(key)) continue;
    const label = `Payment ${fmtMoney(p.amountCents)} · ${byId(state.customers, p.customerId)?.name ?? "customer"} · ${PAYMENT_METHOD_LABEL[p.method]}`;
    if (p.voided) {
      if (link && !link.voided) op({ key, kind: "payment", action: "void", entity: "Payment", label, payload: {}, hash: link.hash, link });
      continue;
    }
    if (link?.voided) continue;
    const cust = live(`customer:${p.customerId}`);
    if (!cust) {
      waiting[key] = "Waiting for the customer to reach QuickBooks";
      continue;
    }
    const inv = appliedInvoice(state, p);
    let invoiceRemoteId: string | undefined;
    let note: string | undefined;
    if (inv && inv.status !== "void") {
      const invLink = links[`invoice:${inv.id}`];
      if (invoiceInScope(a, inv) && !invLink?.skipped) {
        if (!live(`invoice:${inv.id}`)) {
          waiting[key] = `Waiting for invoice ${inv.number} to reach QuickBooks`;
          continue;
        }
        invoiceRemoteId = invLink!.remoteId;
      } else {
        note = `Invoice ${inv.number} isn't synced (${invLink?.skipped ? "handled by hand" : "issued before the sync start date"}), so this payment went in as a customer credit. Apply it to that invoice in QuickBooks.`;
      }
    }
    const payload = paymentPayload(state, p, cust.remoteId, invoiceRemoteId);
    if (!changed(link, payload)) continue;
    op({ key, kind: "payment", action: link ? "update" : "create", entity: "Payment", label, payload, link, note: link ? undefined : note });
  }

  const acc = a.setup.accounts;
  if (acc.stripeClearing && acc.stripeFees) {
    for (const p of payments) {
      if (p.voided || p.source !== "online" || !p.provider?.feeCents) continue;
      const key = `fee:${p.id}`;
      if (links[key] || blocked(key)) continue;
      if (!live(`payment:${p.id}`)) {
        waiting[key] = "Waiting for its payment to reach QuickBooks";
        continue;
      }
      op({ key, kind: "fee", action: "create", entity: "Purchase", label: `Stripe fee ${fmtMoney(p.provider.feeCents)} · ${byId(state.customers, p.customerId)?.name ?? "customer"}`, payload: feePayload(state, p) });
    }
  }
  if (acc.stripeClearing && acc.payoutBank) {
    for (const po of a.payouts) {
      if (po.arrivalDate < a.setup.startDate) continue;
      const key = `payout:${po.id}`;
      if (links[key] || blocked(key)) continue;
      op({ key, kind: "payout", action: "create", entity: "Transfer", label: `Stripe payout ${fmtMoney(po.amountCents)} · ${fmtDate(po.arrivalDate, { year: true })}`, payload: payoutPayload(state, po) });
    }
  }
  return { ops, waiting };
}

// ---------------------------------------------------------------------------
// Status for screens
// ---------------------------------------------------------------------------
export interface RecordSyncStatus {
  state: "synced" | "pending" | "waiting" | "attention" | "skipped" | "voided" | "not-sent";
  text: string;
  link?: SyncLink;
}

export function recordSyncStatus(state: AppState, key: string, now: Instant, plan = planSync(state, now)): RecordSyncStatus {
  const a = state.accounting;
  const link = a.links[key];
  const issue = a.issues.find((i) => i.key === key && i.kind === "error");
  if (issue) return { state: "attention", text: issue.message, link };
  if (link?.skipped) return { state: "skipped", text: "Marked as handled in QuickBooks by hand", link };
  if (plan.ops.some((o) => o.key === key)) return { state: "pending", text: link ? "Update waiting to send" : "Waiting to send", link };
  if (plan.waiting[key]) return { state: "waiting", text: plan.waiting[key], link };
  if (link?.voided) return { state: "voided", text: "Voided in QuickBooks", link };
  if (link) return { state: "synced", text: "In QuickBooks", link };
  if (!setupReady(a)) return { state: "not-sent", text: "QuickBooks setup isn't finished" };
  const [kind, id] = [key.slice(0, key.indexOf(":")), key.slice(key.indexOf(":") + 1)];
  const since = fmtDate(a.setup.startDate, { year: true });
  if (kind === "invoice") {
    const inv = byId(state.invoices, id);
    if (inv?.status === "draft") return { state: "not-sent", text: "Sends to QuickBooks when issued" };
    if (inv?.status === "void") return { state: "not-sent", text: "Void (never sent to QuickBooks)" };
    if (inv && !invoiceInScope(a, inv)) return { state: "not-sent", text: `Not sent: issued before sync started (${since})` };
  }
  if (kind === "payment") {
    const p = byId(state.payments, id);
    if (p?.voided) return { state: "not-sent", text: "Void (never sent to QuickBooks)" };
    if (p && !paymentInScope(a, p)) return { state: "not-sent", text: `Not sent: received before sync started (${since})` };
  }
  return { state: "not-sent", text: "Not sent" };
}

export interface SyncSummary {
  synced: number;
  pending: number;
  waiting: number;
  errors: number;
  checks: number;
}

export function syncSummary(state: AppState, now: Instant): SyncSummary {
  const a = state.accounting;
  const plan = planSync(state, now);
  return {
    synced: Object.values(a.links).filter((l) => !l.skipped).length,
    pending: plan.ops.length,
    waiting: Object.keys(plan.waiting).length,
    errors: a.issues.filter((i) => i.kind === "error").length,
    checks: a.issues.filter((i) => i.kind === "check").length,
  };
}

const QBO_PAGE: Record<SyncRecordKind, (id: string) => string> = {
  customer: (id) => `/app/customerdetail?nameId=${id}`,
  invoice: (id) => `/app/invoice?txnId=${id}`,
  payment: (id) => `/app/recvpayment?txnId=${id}`,
  fee: (id) => `/app/expense?txnId=${id}`,
  payout: (id) => `/app/transfer?txnId=${id}`,
};

/** Link to the record in QuickBooks Online (none for the simulated company). */
export function qboRecordUrl(a: AccountingState, key: string): string | undefined {
  const link = a.links[key];
  if (!link || link.skipped || a.environment === "simulated") return undefined;
  const kind = key.slice(0, key.indexOf(":")) as SyncRecordKind;
  const host = a.environment === "sandbox" ? "https://app.sandbox.qbo.intuit.com" : "https://app.qbo.intuit.com";
  return QBO_PAGE[kind] ? host + QBO_PAGE[kind](link.remoteId) : undefined;
}

/** Link to an online payment in the Stripe Dashboard. */
export function stripePaymentUrl(p: Payment): string | undefined {
  const pr = p.provider;
  if (!pr || pr.provider !== "stripe" || !pr.paymentIntentId) return undefined;
  return `https://dashboard.stripe.com/${pr.livemode ? "" : "test/"}payments/${pr.paymentIntentId}`;
}
