// Quotes, invoices, deposits and balances. Pure functions over integer cents.
//
// Balances come from a payment ledger (confirmed payments only), never from an editable
// "paid" checkbox. A deposit is a payment against the job, so the job's final invoice counts it
// exactly once.

import type { Cents, DepositRule, ID, Invoice, LineItem, LocalDate, Payment, Quote, QuoteVersion } from "./types";
import { lineAmount, pctOf, sumCents } from "./money";
import { addDays } from "./time";

export interface Totals {
  subtotalCents: Cents;
  taxableCents: Cents;
  taxCents: Cents;
  totalCents: Cents;
  includedCount: number;
}

export function lineTotal(li: LineItem): Cents {
  return lineAmount(li.unitPriceCents, li.quantity);
}

/** Totals over billable lines. Tax is a single configurable demo rate applied to taxable lines. */
export function computeTotals(lines: LineItem[], taxRatePct: number): Totals {
  const billable = lines.filter((l) => l.billable);
  const subtotalCents = sumCents(billable.map(lineTotal));
  const taxableCents = sumCents(billable.filter((l) => l.taxable).map(lineTotal));
  const taxCents = taxRatePct > 0 ? pctOf(taxableCents, taxRatePct) : 0;
  return { subtotalCents, taxableCents, taxCents, totalCents: subtotalCents + taxCents, includedCount: lines.length - billable.length };
}

// ---------------------------------------------------------------------------
// Quotes
// ---------------------------------------------------------------------------
export function currentVersion(q: Quote): QuoteVersion {
  return q.versions[q.versions.length - 1];
}

export function approvedVersion(q: Quote): QuoteVersion | undefined {
  return [...q.versions].reverse().find((v) => v.status === "approved");
}

/** Valid through the end of the expiration day (business time). */
export function isQuoteExpired(v: QuoteVersion, today: LocalDate): boolean {
  return v.status === "sent" && !!v.expiresOn && today > v.expiresOn;
}

export function quoteExpiry(issuedOn: LocalDate, validDays: number): LocalDate {
  return addDays(issuedOn, validDays);
}

export type QuoteState = "draft" | "sent" | "expired" | "approved" | "revision-draft" | "revision-sent" | "revision-expired";

export function quoteState(q: Quote, today: LocalDate): QuoteState {
  const cur = currentVersion(q);
  const approved = approvedVersion(q);
  if (cur.status === "approved") return "approved";
  if (approved) {
    if (cur.status === "draft") return "revision-draft";
    return isQuoteExpired(cur, today) ? "revision-expired" : "revision-sent";
  }
  if (cur.status === "draft") return "draft";
  return isQuoteExpired(cur, today) ? "expired" : "sent";
}

export function depositRequired(rule: DepositRule, totalCents: Cents): Cents {
  if (rule.type === "percent") return Math.min(totalCents, pctOf(totalCents, rule.percent));
  if (rule.type === "amount") return Math.min(totalCents, rule.amountCents);
  return 0;
}

export function describeDeposit(rule: DepositRule): string {
  if (rule.type === "percent") return `${rule.percent}% deposit`;
  if (rule.type === "amount") return "Fixed deposit";
  return "No deposit";
}

// ---------------------------------------------------------------------------
// Ledger
// ---------------------------------------------------------------------------
export function confirmedPayments(payments: Payment[]): Payment[] {
  return payments.filter((p) => !p.voided);
}

/** Every confirmed payment that counts toward an invoice: direct payments plus the job's deposits. */
export function paymentsForInvoice(inv: Invoice, payments: Payment[]): Payment[] {
  return confirmedPayments(payments).filter(
    (p) => (p.target.kind === "invoice" && p.target.invoiceId === inv.id) || (!!inv.jobId && p.target.kind === "deposit" && p.target.jobId === inv.jobId)
  );
}

export function depositPaidForJob(jobId: ID, payments: Payment[]): Cents {
  return sumCents(confirmedPayments(payments).filter((p) => p.target.kind === "deposit" && p.target.jobId === jobId).map((p) => p.amountCents));
}

export type InvoiceStatus = "draft" | "sent" | "partial" | "paid" | "overdue" | "void";

export interface InvoiceSummary extends Totals {
  paidCents: Cents;
  depositCreditCents: Cents;
  balanceCents: Cents;
  status: InvoiceStatus;
  payments: Payment[];
}

/**
 * `overdueAfterDays`: invoices are due on receipt (due date = issue date); they are shown as
 * Overdue once unpaid this many days past the due date. Proposed default 14 — configurable.
 */
export function summarizeInvoice(inv: Invoice, payments: Payment[], today: LocalDate, overdueAfterDays = 0): InvoiceSummary {
  const totals = computeTotals(inv.lineItems, inv.taxRatePct);
  const applied = paymentsForInvoice(inv, payments).sort((a, b) => (a.receivedOn + a.recordedAt).localeCompare(b.receivedOn + b.recordedAt));
  const paidCents = sumCents(applied.map((p) => p.amountCents));
  const depositCreditCents = sumCents(applied.filter((p) => p.target.kind === "deposit").map((p) => p.amountCents));
  const balanceCents = totals.totalCents - paidCents;
  let status: InvoiceStatus;
  if (inv.status === "void") status = "void";
  else if (inv.status === "draft") status = "draft";
  else if (balanceCents <= 0) status = "paid";
  else if (inv.dueOn && today > addDays(inv.dueOn, overdueAfterDays)) status = "overdue";
  else if (paidCents > 0) status = "partial";
  else status = "sent";
  return { ...totals, paidCents, depositCreditCents, balanceCents, status, payments: applied };
}

export const INVOICE_STATUS_LABEL: Record<InvoiceStatus, string> = {
  draft: "Draft",
  sent: "Sent · unpaid",
  partial: "Partially paid",
  paid: "Paid",
  overdue: "Overdue",
  void: "Void",
};

export const PAYMENT_METHOD_LABEL: Record<Payment["method"], string> = {
  card: "Card (online)",
  "cash-app-pay": "Cash App Pay (online)",
  cash: "Cash",
  check: "Check",
  venmo: "Venmo",
  "cash-app": "Cash App",
  other: "Other",
};

export interface ManualPaymentInput {
  amountCents: Cents;
  method: Payment["method"];
  receivedOn: LocalDate;
  checkNumber?: string;
  reference?: string;
}

/** Validation for an owner-recorded (external) payment. Returns plain-language errors. */
export function validateManualPayment(input: ManualPaymentInput, balanceCents: Cents): string[] {
  const errors: string[] = [];
  if (!Number.isInteger(input.amountCents) || input.amountCents <= 0) errors.push("Enter an amount greater than $0.");
  if (input.amountCents > balanceCents) errors.push("That's more than the amount still owed.");
  if (input.method === "card" || input.method === "cash-app-pay") errors.push("Online payments come from the payment provider, not manual entry.");
  if (input.method === "check" && !input.checkNumber?.trim()) errors.push("Check number is required for checks.");
  if (input.method === "other" && !input.reference?.trim()) errors.push("Add a short reference for other payment methods.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.receivedOn)) errors.push("Enter the date the payment was received.");
  return errors;
}
