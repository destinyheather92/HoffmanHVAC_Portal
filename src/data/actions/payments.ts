// Payments: owner-recorded external payments and (simulated) provider checkouts.
//
// Every confirmed payment is a ledger entry; balances are computed from the ledger. Recording a
// cash/check/Venmo/Cash App payment records receipt — it never pretends to charge anyone.

import type { AppState } from "../../domain/state";
import { byId } from "../../domain/state";
import type { Cents, CheckoutSession, ID, LocalDate, Payment, PaymentEvent, PaymentTarget } from "../../domain/types";
import { requireCap } from "../../domain/permissions";
import { approvedVersion, computeTotals, depositPaidForJob, depositRequired, PAYMENT_METHOD_LABEL, summarizeInvoice, validateManualPayment, type ManualPaymentInput } from "../../domain/billing";
import { simulatedEvent, type SimulatedOutcome } from "../../domain/payments";
import { localDateOf } from "../../domain/time";
import { fmtMoney } from "../../domain/money";
import { ActionError, replace, requireCustomerSession, today, withActivity, type Ctx } from "./common";
import { activateTermIfPaid } from "./agreements";

export function targetBalance(state: AppState, target: PaymentTarget, on: LocalDate): { balanceCents: Cents; customerId: ID; label: string } {
  if (target.kind === "invoice") {
    const inv = byId(state.invoices, target.invoiceId);
    if (!inv) throw new ActionError("Invoice not found.");
    if (inv.status === "void") throw new ActionError("This invoice is void.");
    return { balanceCents: summarizeInvoice(inv, state.payments, on).balanceCents, customerId: inv.customerId, label: `invoice ${inv.number}` };
  }
  const quote = byId(state.quotes, target.quoteId);
  const appr = quote && approvedVersion(quote);
  if (!quote || !appr) throw new ActionError("The quote must be approved before a deposit can be taken.");
  const required = depositRequired(appr.deposit, appr.approvedTotalCents ?? computeTotals(appr.lineItems, appr.taxRatePct).totalCents);
  return { balanceCents: Math.max(0, required - depositPaidForJob(target.jobId, state.payments)), customerId: quote.customerId, label: `deposit for quote ${quote.number}` };
}

/** After any confirmed payment: issue a draft invoice it was applied to, and activate a paid agreement term. */
function afterConfirmedPayment(state: AppState, payment: Payment, ctx: Ctx): AppState {
  let next = state;
  if (payment.target.kind === "invoice") {
    const inv = byId(next.invoices, payment.target.invoiceId)!;
    if (inv.status === "draft") {
      // Payment collected before the invoice was emailed: it becomes issued (not emailed).
      next = { ...next, invoices: replace(next.invoices, inv.id, { status: "sent", issuedOn: inv.issuedOn ?? payment.receivedOn, dueOn: inv.dueOn ?? payment.receivedOn }) };
      if (inv.jobId) next = { ...next, jobs: replace(next.jobs, inv.jobId, { billing: "invoiced" }) };
    }
    if (inv.kind === "agreement" && inv.agreementTermId) next = activateTermIfPaid(next, inv.agreementTermId, payment.receivedOn, ctx);
  }
  return next;
}

export function recordPayment(state: AppState, input: ManualPaymentInput & { target: PaymentTarget }, ctx: Ctx) {
  const user = requireCap(state, "record-payments");
  const { balanceCents, customerId, label } = targetBalance(state, input.target, input.receivedOn || today(ctx));
  const errors = validateManualPayment(input, balanceCents);
  if (errors.length) throw new ActionError(errors[0], errors);
  const payment: Payment = {
    id: ctx.id("pay"),
    customerId,
    target: input.target,
    amountCents: input.amountCents,
    method: input.method,
    receivedOn: input.receivedOn,
    checkNumber: input.method === "check" ? input.checkNumber!.trim() : undefined,
    reference: input.reference?.trim() || undefined,
    source: "manual",
    recordedBy: user.id,
    recordedAt: ctx.now,
  };
  let next: AppState = { ...state, payments: [...state.payments, payment] };
  next = afterConfirmedPayment(next, payment, ctx);
  next = withActivity(next, ctx, `recorded ${PAYMENT_METHOD_LABEL[payment.method].toLowerCase()}${payment.checkNumber ? ` #${payment.checkNumber}` : ""} of ${fmtMoney(payment.amountCents)} for ${label}`, { customerId, invoiceId: input.target.kind === "invoice" ? input.target.invoiceId : undefined, jobId: input.target.kind === "deposit" ? input.target.jobId : undefined });
  return { state: next, result: { paymentId: payment.id } };
}

/** Correct a mistaken manual entry. Kept in the ledger, marked void, with who and why. */
export function voidPayment(state: AppState, input: { paymentId: ID; reason: string }, ctx: Ctx) {
  const user = requireCap(state, "record-payments");
  const p = byId(state.payments, input.paymentId);
  if (!p || p.voided) throw new ActionError("Payment not found.");
  if (p.source === "online") throw new ActionError("Online payments are refunded through the payment provider, not voided here.");
  if (!input.reason.trim()) throw new ActionError("Add a reason.");
  const next = { ...state, payments: replace(state.payments, p.id, { voided: { by: user.id, at: ctx.now, reason: input.reason.trim() } }) };
  return withActivity(next, ctx, `voided a ${fmtMoney(p.amountCents)} ${PAYMENT_METHOD_LABEL[p.method].toLowerCase()} payment: ${input.reason.trim()}`, { customerId: p.customerId });
}

// ---------------------------------------------------------------------------
// Online checkout (simulated provider)
// ---------------------------------------------------------------------------
export function startCheckout(state: AppState, input: { target: PaymentTarget; method: "card" | "cash-app-pay" }, ctx: Ctx) {
  const { balanceCents, customerId } = targetBalance(state, input.target, today(ctx));
  requireCustomerSession(state, customerId);
  if (balanceCents <= 0) throw new ActionError("Nothing is owed right now.");
  if (input.target.kind === "invoice" && byId(state.invoices, input.target.invoiceId)?.status !== "sent") throw new ActionError("This invoice isn't ready for payment.");
  const session: CheckoutSession = { id: ctx.id("chk"), customerId, target: input.target, amountCents: balanceCents, status: "open", method: input.method, createdAt: ctx.now, updatedAt: ctx.now, events: [] };
  return { state: { ...state, checkouts: [...state.checkouts, session] }, result: { checkoutId: session.id, amountCents: balanceCents } };
}

/**
 * Apply a provider event. Repeat-safe: an event id is applied once, and a checkout produces at
 * most one payment even if the provider sends several success events.
 */
export interface EventResult {
  applied: boolean;
  reason: string;
  paymentId?: ID;
}

export function processPaymentEvent(state: AppState, input: { event: PaymentEvent }, ctx: Ctx): { state: AppState; result: EventResult } {
  const e = input.event;
  if (state.processedEventIds.includes(e.id)) return { state, result: { applied: false, reason: "duplicate event ignored" } };
  const session = byId(state.checkouts, e.checkoutId);
  let next: AppState = { ...state, processedEventIds: [...state.processedEventIds, e.id] };
  if (!session) return { state: next, result: { applied: false, reason: "unknown checkout" } };
  const log = [...session.events, e];

  if (e.type === "payment.pending") {
    if (session.status === "succeeded") return { state: next, result: { applied: false, reason: "already paid" } };
    next = { ...next, checkouts: replace(next.checkouts, session.id, { status: "pending", updatedAt: ctx.now, events: log }) };
    return { state: next, result: { applied: false, reason: "pending — balance unchanged" } };
  }
  if (e.type === "payment.failed") {
    if (session.status === "succeeded") return { state: next, result: { applied: false, reason: "already paid" } };
    next = { ...next, checkouts: replace(next.checkouts, session.id, { status: "failed", failureReason: e.failureReason, updatedAt: ctx.now, events: log }) };
    return { state: next, result: { applied: false, reason: "failed — balance unchanged" } };
  }
  // payment.succeeded
  if (session.status === "succeeded" || next.payments.some((p) => p.checkoutId === session.id)) {
    next = { ...next, checkouts: replace(next.checkouts, session.id, { events: log }) };
    return { state: next, result: { applied: false, reason: "checkout already paid — no duplicate payment" } };
  }
  const payment: Payment = {
    id: ctx.id("pay"),
    customerId: session.customerId,
    target: session.target,
    amountCents: e.amountCents,
    method: e.method === "cash-app-pay" ? "cash-app-pay" : "card",
    receivedOn: localDateOf(e.occurredAt),
    source: "online",
    recordedBy: "system",
    recordedAt: ctx.now,
    checkoutId: session.id,
    providerEventId: e.id,
    provider: e.provider,
    reference: e.provider?.provider === "stripe" ? `Stripe ${e.provider.paymentIntentId ?? e.provider.checkoutSessionId ?? ""}`.trim() : `Simulated checkout ${session.id}`,
  };
  next = { ...next, payments: [...next.payments, payment], checkouts: replace(next.checkouts, session.id, { status: "succeeded", method: payment.method === "cash-app-pay" ? "cash-app-pay" : "card", updatedAt: ctx.now, events: log }) };
  next = afterConfirmedPayment(next, payment, ctx);
  next = withActivity(next, ctx, `received an online payment of ${fmtMoney(payment.amountCents)} (${e.provider?.provider === "stripe" ? "confirmed by Stripe" : "verified provider event"})`, { customerId: session.customerId });
  return { state: next, result: { applied: true, reason: "payment confirmed", paymentId: payment.id } };
}

/** The checkout continues on Stripe's hosted page: remember which Stripe session belongs to it. */
export function attachProviderSession(state: AppState, input: { checkoutId: ID; sessionId: string; livemode: boolean }, ctx: Ctx) {
  const session = byId(state.checkouts, input.checkoutId);
  if (!session) throw new ActionError("Checkout not found.");
  requireCustomerSession(state, session.customerId);
  return { ...state, checkouts: replace(state.checkouts, session.id, { provider: { name: "stripe", sessionId: input.sessionId, livemode: input.livemode }, updatedAt: ctx.now }) };
}

/** The simulated hosted checkout page's buttons. */
export function simulateCheckoutOutcome(state: AppState, input: { checkoutId: ID; outcome: SimulatedOutcome }, ctx: Ctx): { state: AppState; result: EventResult } {
  const session = byId(state.checkouts, input.checkoutId);
  if (!session) throw new ActionError("Checkout not found.");
  const event = simulatedEvent(session, input.outcome, ctx.now, ctx.id("evt"));
  return processPaymentEvent(state, { event }, ctx);
}

/** Demo control: deliver the same provider event again to show it isn't applied twice. */
export function replayPaymentEvent(state: AppState, input: { checkoutId: ID }, ctx: Ctx): { state: AppState; result: EventResult } {
  const session = byId(state.checkouts, input.checkoutId);
  const last = session?.events[session.events.length - 1];
  if (!last) throw new ActionError("No event to replay.");
  return processPaymentEvent(state, { event: last }, ctx);
}
