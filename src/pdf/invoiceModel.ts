// Everything an invoice PDF (or the customer's invoice page) shows — built only from
// customer-facing fields. Private team notes, gate codes and internal photos can't reach it.
// Processor fees are Hoffman's own cost, so they stay off too (they're on the invoice screen
// and in QuickBooks).

import type { AppState } from "../domain/state";
import { byId } from "../domain/state";
import type { Cents, ID, LocalDate, Payment } from "../domain/types";
import { PAYMENT_METHOD_LABEL, summarizeInvoice, INVOICE_STATUS_LABEL } from "../domain/billing";
import { lineAmount } from "../domain/money";
import { toLocal } from "../domain/time";

export interface PaymentReference {
  label: string;
  value: string;
  url?: string;
}

/** One payment applied to the invoice, with every number needed to trace it. */
export interface InvoicePaymentRecord {
  id: ID;
  receivedOn: LocalDate;
  /** Online payments: business-local time ("HH:MM") the processor confirmed it. */
  confirmedTime?: string;
  method: string;
  /** e.g. "Visa •••• 4242" (never a card number). */
  methodDetail?: string;
  /** "Deposit on quote Q-1047" or "Payment on this invoice". */
  appliedAs: string;
  /** "Recorded by Destiny Hoffman" or "Verified by Stripe". */
  confirmedBy: string;
  /** Check number, processor transaction IDs, the staff-entered reference, receipt, app payment ID. */
  references: PaymentReference[];
  amountCents: Cents;
  /** What was still owed after this payment. */
  balanceAfterCents: Cents;
}

function paymentRecord(state: AppState, p: Payment, balanceAfterCents: Cents): InvoicePaymentRecord {
  const pr = p.provider;
  const stripe = pr?.provider === "stripe";
  const references: PaymentReference[] = [];
  if (p.checkNumber) references.push({ label: "Check", value: `#${p.checkNumber}` });
  if (pr?.paymentIntentId) references.push({ label: stripe ? "Stripe payment" : "Transaction", value: pr.paymentIntentId });
  if (pr?.chargeId) references.push({ label: stripe ? "Stripe charge" : "Charge", value: pr.chargeId });
  if (!pr && p.reference) references.push({ label: "Reference", value: p.reference });
  if (pr?.receiptUrl) references.push({ label: "Receipt", value: "View card receipt", url: pr.receiptUrl });
  references.push({ label: "Payment ID", value: p.id });

  const quote = p.target.kind === "deposit" ? byId(state.quotes, p.target.quoteId) : undefined;
  let confirmedBy: string;
  if (p.source === "manual") confirmedBy = `Recorded by ${byId(state.users, p.recordedBy)?.name ?? "staff"}`;
  else if (stripe) confirmedBy = `Verified by Stripe${pr!.livemode ? "" : " (test mode)"}`;
  else if (pr) confirmedBy = "Verified online (simulated processor)";
  else confirmedBy = "Verified online payment";

  const method = PAYMENT_METHOD_LABEL[p.method];
  return {
    id: p.id,
    receivedOn: p.receivedOn,
    confirmedTime: p.source === "online" ? toLocal(p.recordedAt).time : undefined,
    method,
    // "Visa •••• 4242" adds something; "Cash App Pay" under "Cash App Pay (online)" doesn't.
    methodDetail: pr?.methodLabel && !method.startsWith(pr.methodLabel) ? pr.methodLabel : undefined,
    appliedAs: p.target.kind === "deposit" ? `Deposit${quote ? ` on quote ${quote.number}` : ""}` : "Payment on this invoice",
    confirmedBy,
    references,
    amountCents: p.amountCents,
    balanceAfterCents,
  };
}

export function buildInvoiceModel(state: AppState, invoiceId: ID, today: LocalDate) {
  const inv = byId(state.invoices, invoiceId);
  if (!inv) return undefined;
  const customer = byId(state.customers, inv.customerId)!;
  const property = byId(state.properties, inv.propertyId)!;
  const job = inv.jobId ? byId(state.jobs, inv.jobId) : undefined;
  const s = summarizeInvoice(inv, state.payments, today, state.settings.invoices.overdueAfterDays);
  const term = inv.agreementTermId ? byId(state.terms, inv.agreementTermId) : undefined;
  const agreement = term ? byId(state.agreements, term.agreementId) : undefined;
  let owed = s.totalCents;
  const payments = s.payments.map((p) => paymentRecord(state, p, (owed -= p.amountCents)));
  return {
    business: state.settings.business,
    number: inv.number,
    kind: inv.kind,
    status: s.status,
    statusLabel: INVOICE_STATUS_LABEL[s.status],
    issuedOn: inv.issuedOn ?? today,
    dueOn: inv.dueOn ?? inv.issuedOn ?? today,
    terms: "Due on receipt",
    draft: inv.status === "draft",
    customer: { name: customer.name, contactName: customer.billing.contactName, email: customer.billing.email, phone: customer.billing.phone, address: customer.billing.address },
    service: { label: property.label, address: property.address },
    workTitle: job ? `Job #${job.number} · ${job.title}` : agreement ? `Maintenance agreement ${agreement.number} · term ${term!.termNumber}` : "",
    workDescription: job?.description ?? "",
    lines: inv.lineItems.map((l) => ({ description: l.description, unit: l.unit, quantity: l.quantity, unitPriceCents: l.unitPriceCents, amountCents: l.billable ? lineAmount(l.unitPriceCents, l.quantity) : 0, included: !l.billable, taxable: l.taxable })),
    taxRatePct: inv.taxRatePct,
    taxLabel: state.settings.tax.label,
    subtotalCents: s.subtotalCents,
    taxCents: s.taxCents,
    totalCents: s.totalCents,
    payments,
    paidCents: s.paidCents,
    balanceCents: s.balanceCents,
    note: inv.note,
    portalLink: `/portal/${customer.portalToken}/invoices/${inv.id}`,
    photos: inv.jobId ? state.photos.filter((p) => p.jobId === inv.jobId && p.onInvoice).map((p) => ({ id: p.id, caption: p.caption, stage: p.stage, sample: p.sample, width: p.width, height: p.height })) : [],
  };
}

export type InvoiceModel = NonNullable<ReturnType<typeof buildInvoiceModel>>;
