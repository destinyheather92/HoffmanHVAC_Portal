// Read-only views computed from the records, shared by every screen (and the tests).

import type { AppState } from "../domain/state";
import { byId } from "../domain/state";
import type { Agreement, ID, Instant, Job, LocalDate, Visit } from "../domain/types";
import { approvedVersion, currentVersion, INVOICE_STATUS_LABEL, quoteState, summarizeInvoice, depositPaidForJob, depositRequired, computeTotals } from "../domain/billing";
import { agreementStatus, AGREEMENT_STATUS_LABEL, currentTerm } from "../domain/agreements";
import { localDateOf } from "../domain/time";
import { findConflicts } from "../domain/scheduling";
import { scheduleContext } from "./actions/common";

export type Tone = "ok" | "warn" | "bad" | "info" | "brand" | "ink" | undefined;

export function jobVisits(state: AppState, jobId: ID): Visit[] {
  return state.visits.filter((v) => v.jobId === jobId).sort((a, b) => (a.start ?? "9").localeCompare(b.start ?? "9"));
}

/** The visit to show for a job: the next open one, else the latest. */
export function primaryVisit(state: AppState, jobId: ID): Visit | undefined {
  const visits = jobVisits(state, jobId);
  return visits.find((v) => v.status === "scheduled") ?? visits.find((v) => v.status === "needs-scheduling") ?? visits[visits.length - 1];
}

export function depositInfo(state: AppState, job: Job) {
  if (job.kind !== "installation" || !job.quoteId) return null;
  const q = byId(state.quotes, job.quoteId);
  const appr = q && approvedVersion(q);
  if (!q || !appr) return null;
  const required = depositRequired(appr.deposit, appr.approvedTotalCents ?? computeTotals(appr.lineItems, appr.taxRatePct).totalCents);
  const paid = depositPaidForJob(job.id, state.payments);
  return { quote: q, version: appr, required, paid, pending: paid < required };
}

export function jobStatus(state: AppState, job: Job, today: LocalDate): { label: string; tone: Tone } {
  if (job.status === "canceled") return { label: "Canceled", tone: "ink" };
  if (job.status === "completed") {
    if (job.billing === "ready") return { label: "Ready to invoice", tone: "brand" };
    if (job.billing === "covered") return { label: "Done · covered by agreement", tone: "ok" };
    if (job.billing === "no-charge") return { label: "Done · no charge", tone: "ok" };
    const inv = job.invoiceId && byId(state.invoices, job.invoiceId);
    if (inv) {
      const s = summarizeInvoice(inv, state.payments, today, state.settings.invoices.overdueAfterDays);
      return { label: `Invoiced · ${INVOICE_STATUS_LABEL[s.status].toLowerCase()}`, tone: s.status === "paid" ? "ok" : s.status === "overdue" ? "bad" : "warn" };
    }
    return { label: "Completed", tone: "ok" };
  }
  if (job.status === "in-progress") return { label: "In progress", tone: "info" };
  if (job.kind === "installation") {
    const q = job.quoteId && byId(state.quotes, job.quoteId);
    if (!q) return { label: "Needs quote", tone: "warn" };
    const qs = quoteState(q, today);
    if (qs === "draft") return { label: "Quote draft", tone: undefined };
    if (qs === "sent") return { label: "Quote sent", tone: "info" };
    if (qs === "expired") return { label: "Quote expired", tone: "bad" };
    const d = depositInfo(state, job);
    if (d?.pending) return { label: "Deposit pending", tone: "warn" };
  }
  const v = primaryVisit(state, job.id);
  if (v?.status === "needs-scheduling") return { label: "Needs scheduling", tone: "warn" };
  if (v?.status === "scheduled") return { label: "Scheduled", tone: "info" };
  return { label: "Open", tone: undefined };
}

export function readyToInvoice(state: AppState): Job[] {
  return state.jobs.filter((j) => j.status === "completed" && j.billing === "ready").sort((a, b) => (b.completedAt ?? "").localeCompare(a.completedAt ?? ""));
}

export function depositsAwaiting(state: AppState) {
  return state.jobs
    .filter((j) => j.status !== "canceled" && j.status !== "completed")
    .map((j) => ({ job: j, d: depositInfo(state, j) }))
    .filter((x): x is { job: Job; d: NonNullable<ReturnType<typeof depositInfo>> } => !!x.d && x.d.pending);
}

export function needsScheduling(state: AppState): Visit[] {
  return state.visits.filter((v) => v.status === "needs-scheduling" && byId(state.jobs, v.jobId)?.status !== "canceled" && !waitingOnQuote(state, byId(state.jobs, v.jobId)!));
}

/** Installation visits whose quote is out with the customer aren't actionable scheduling work yet. */
export function waitingOnQuote(state: AppState, job: Job): boolean {
  if (job.kind !== "installation") return false;
  const q = job.quoteId ? byId(state.quotes, job.quoteId) : undefined;
  return !!q && !approvedVersion(q);
}

export function openInvoices(state: AppState, today: LocalDate) {
  return state.invoices
    .filter((i) => i.status === "sent")
    .map((i) => ({ invoice: i, summary: summarizeInvoice(i, state.payments, today, state.settings.invoices.overdueAfterDays) }))
    .filter((x) => x.summary.balanceCents > 0);
}

export function unreadConversations(state: AppState, userId: ID) {
  return state.conversations.filter((c) => state.messages.some((m) => m.conversationId === c.id && m.author.kind === "customer" && m.at > (c.readAt[userId] ?? "")));
}

export function pendingReminders(state: AppState, limit = 8) {
  return state.reminders.filter((r) => r.status === "pending").sort((a, b) => a.dueAt.localeCompare(b.dueAt)).slice(0, limit);
}

export function visitsOn(state: AppState, date: LocalDate): Visit[] {
  return state.visits.filter((v) => v.status !== "canceled" && v.status !== "needs-scheduling" && v.start?.startsWith(date)).sort((a, b) => a.start!.localeCompare(b.start!));
}

export function conflictsBetween(state: AppState, from: LocalDate, to: LocalDate) {
  return findConflicts(scheduleContext(state), from, to);
}

export function agreementSummary(state: AppState, a: Agreement, today: LocalDate) {
  const terms = state.terms.filter((t) => t.agreementId === a.id).sort((x, y) => x.termNumber - y.termNumber);
  const status = agreementStatus(terms, today, state.settings.agreements.renewalReminderDays, !!a.canceledAt);
  const term = currentTerm(terms, today);
  const pendingTerm = terms.find((t) => t.status === "awaiting-payment");
  const visits = state.jobs
    .filter((j) => j.agreement?.agreementId === a.id)
    .map((j) => ({ job: j, visit: primaryVisit(state, j.id), term: terms.find((t) => t.id === j.agreement!.termId)! }))
    .sort((x, y) => x.term.termNumber - y.term.termNumber || x.job.agreement!.visitNumber - y.job.agreement!.visitNumber);
  return { terms, status, statusLabel: AGREEMENT_STATUS_LABEL[status], term, pendingTerm, visits };
}

export function quoteFor(state: AppState, job: Job) {
  const q = job.quoteId ? byId(state.quotes, job.quoteId) : undefined;
  return q ? { quote: q, current: currentVersion(q), approved: approvedVersion(q) } : undefined;
}

export function customerTimeline(state: AppState, customerId: ID, propertyId?: ID) {
  const inScope = (p: ID) => !propertyId || p === propertyId;
  type Item = { at: string; kind: "job" | "invoice" | "agreement" | "quote" | "photo"; id: ID; title: string; sub: string };
  const items: Item[] = [];
  for (const j of state.jobs) if (j.customerId === customerId && inScope(j.propertyId)) items.push({ at: primaryVisit(state, j.id)?.start ?? j.completedAt ?? j.createdAt, kind: "job", id: j.id, title: `#${j.number} ${j.title}`, sub: j.kind });
  for (const i of state.invoices) if (i.customerId === customerId && inScope(i.propertyId) && i.status !== "void") items.push({ at: i.issuedOn ?? i.createdAt, kind: "invoice", id: i.id, title: i.number, sub: i.kind });
  for (const a of state.agreements) if (a.customerId === customerId && inScope(a.propertyId)) items.push({ at: a.createdAt, kind: "agreement", id: a.id, title: a.number, sub: "agreement" });
  return items.sort((a, b) => b.at.localeCompare(a.at));
}

export function businessToday(now: Instant): LocalDate {
  return localDateOf(now);
}
