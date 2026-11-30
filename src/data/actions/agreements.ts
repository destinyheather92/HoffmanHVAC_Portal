// Maintenance agreements: one entry → price → payment → activation → two visits.
//
// Activation is repeat-safe. It only happens once per term, only after confirmed full payment,
// and each included visit is tied to (term, visit number) so it can never be created twice.

import type { AppState } from "../../domain/state";
import { byId } from "../../domain/state";
import type { Agreement, AgreementTerm, ID, Job, LineItem, LocalDate, Visit } from "../../domain/types";
import { requireCap } from "../../domain/permissions";
import { agreementPrice, renewalAnchor, termEndDate, visitTargets } from "../../domain/agreements";
import { summarizeInvoice } from "../../domain/billing";
import { maintenanceMinutes } from "../../domain/scheduling";
import { fmtDate } from "../../domain/time";
import { fmtMoney } from "../../domain/money";
import { ActionError, actorId, nextNumber, replace, today, withActivity, type Ctx } from "./common";
import { createInvoiceRecord } from "./billing";
import { placeVisit } from "./schedule";

function agreementLines(state: AppState, systemIds: ID[], pricePerSystem: number, ctx: Ctx): LineItem[] {
  return systemIds.map((id) => {
    const s = byId(state.systems, id)!;
    return { id: ctx.id("li"), description: `Annual maintenance agreement — ${s.name} (2 visits per year)`, unit: "system / year", quantity: 1, unitPriceCents: pricePerSystem, taxable: false, billable: true, source: "agreement" as const };
  });
}

export function createAgreement(state: AppState, input: { customerId: ID; propertyId: ID; systemIds: ID[] }, ctx: Ctx) {
  requireCap(state, "manage-agreements");
  const property = byId(state.properties, input.propertyId);
  if (!property || property.customerId !== input.customerId) throw new ActionError("Pick a property that belongs to this customer.");
  const systemIds = [...new Set(input.systemIds)];
  if (systemIds.length === 0) throw new ActionError("Select at least one system to cover.");
  if (systemIds.some((id) => byId(state.systems, id)?.propertyId !== property.id)) throw new ActionError("Covered systems must be at this property.");
  const overlapping = state.agreements.find((a) => !a.canceledAt && a.propertyId === property.id && a.systemIds.some((id) => systemIds.includes(id)));
  if (overlapping) throw new ActionError(`Some of these systems are already covered by agreement ${overlapping.number}. Open it instead of creating a duplicate.`);

  const price = state.settings.agreements.pricePerSystemCents;
  const numbered = nextNumber(state, "agreement");
  const agreement: Agreement = { id: ctx.id("agr"), number: `A-${numbered.n}`, customerId: input.customerId, propertyId: property.id, systemIds, createdAt: ctx.now, createdBy: actorId(state) };
  const termId = ctx.id("term");
  const inv = createInvoiceRecord(numbered.state, { kind: "agreement", customerId: input.customerId, propertyId: property.id, agreementTermId: termId, lineItems: agreementLines(state, systemIds, price, ctx) }, ctx);
  const term: AgreementTerm = { id: termId, agreementId: agreement.id, termNumber: 1, systemIds, pricePerSystemCents: price, priceCents: agreementPrice(systemIds.length, price), invoiceId: inv.invoice.id, status: "awaiting-payment", createdAt: ctx.now };
  let next: AppState = { ...inv.state, invoices: inv.state.invoices.map((i) => (i.id === inv.invoice.id ? { ...i, taxRatePct: 0 } : i)), agreements: [...inv.state.agreements, agreement], terms: [...inv.state.terms, term] };
  next = withActivity(next, ctx, `created maintenance agreement ${agreement.number}: ${systemIds.length} system${systemIds.length === 1 ? "" : "s"}, ${fmtMoney(term.priceCents)}/year (awaiting payment)`, { agreementId: agreement.id, customerId: agreement.customerId, invoiceId: inv.invoice.id });
  return { state: next, result: { agreementId: agreement.id, termId, invoiceId: inv.invoice.id } };
}

/**
 * Activate a term once its invoice is fully paid. Safe to call any number of times: a term
 * activates once, and visits are keyed by (term, visit number).
 */
export function activateTermIfPaid(state: AppState, termId: ID, paidOn: LocalDate, ctx: Ctx): AppState {
  const term = byId(state.terms, termId);
  if (!term || term.status !== "awaiting-payment") return state;
  const inv = byId(state.invoices, term.invoiceId);
  if (!inv) return state;
  const summary = summarizeInvoice(inv, state.payments, today(ctx));
  if (summary.balanceCents > 0) return state; // partial or no payment: nothing activates
  const agreement = byId(state.agreements, term.agreementId)!;
  if (agreement.canceledAt) return state;

  let anchor = paidOn;
  let anchorRule = "First term: anchored to the confirmed payment date.";
  if (term.renewsTermId) {
    const prev = byId(state.terms, term.renewsTermId);
    if (prev?.endDate) {
      const r = renewalAnchor(prev.endDate, paidOn, state.settings.agreements.renewalAnchorRule);
      anchor = r.anchor;
      anchorRule = r.explanation;
    }
  }
  let next: AppState = {
    ...state,
    terms: replace(state.terms, term.id, { status: "active", anchorDate: anchor, startDate: anchor, endDate: termEndDate(anchor), paidOn, activatedAt: ctx.now, anchorRule }),
  };

  const durationMin = maintenanceMinutes(term.systemIds.length, state.settings.schedule.minutesPerSystem);
  for (const { visitNumber, targetDate } of visitTargets(anchor, state.settings.agreements.visitMonths)) {
    const exists = next.jobs.some((j) => j.agreement?.termId === term.id && j.agreement.visitNumber === visitNumber);
    if (exists) continue;
    const numbered = nextNumber(next, "job");
    next = numbered.state;
    const job: Job = {
      id: ctx.id("job"),
      number: numbered.n,
      customerId: agreement.customerId,
      propertyId: agreement.propertyId,
      kind: "maintenance",
      title: `Agreement maintenance · visit ${visitNumber} of 2`,
      description: `Included maintenance visit ${visitNumber} of 2 (agreement ${agreement.number}, term ${term.termNumber}) for ${term.systemIds.length} system${term.systemIds.length === 1 ? "" : "s"}.`,
      systemIds: term.systemIds,
      status: "open",
      billing: "not-ready",
      agreement: { agreementId: agreement.id, termId: term.id, visitNumber },
      materials: [],
      createdAt: ctx.now,
      createdBy: "system",
    };
    const draft: Visit = { id: ctx.id("vis"), jobId: job.id, status: "needs-scheduling", durationMin, targetDate, notices: [], history: [{ at: ctx.now, by: "system", text: `Created by agreement activation; due ${fmtDate(targetDate, { year: true })}` }] };
    next = { ...next, jobs: [...next.jobs, job] };
    const placed = placeVisit(next, draft, { mode: "auto", fromDate: targetDate }, ctx);
    next = { ...next, visits: [...next.visits, placed] };
  }
  return withActivity(next, ctx, `activated agreement ${agreement.number} term ${term.termNumber} (paid ${fmtDate(paidOn, { year: true })}); created its two maintenance visits`, { agreementId: agreement.id, customerId: agreement.customerId });
}

/** Start a renewal: a new term awaiting payment. No visits until the renewal is paid. Never charged automatically. */
export function renewAgreement(state: AppState, input: { agreementId: ID }, ctx: Ctx) {
  requireCap(state, "manage-agreements");
  const agreement = byId(state.agreements, input.agreementId);
  if (!agreement || agreement.canceledAt) throw new ActionError("Agreement not found.");
  const terms = state.terms.filter((t) => t.agreementId === agreement.id).sort((a, b) => a.termNumber - b.termNumber);
  const pending = terms.find((t) => t.status === "awaiting-payment");
  if (pending) return { state, result: { termId: pending.id, invoiceId: pending.invoiceId, existing: true } };
  const latest = terms[terms.length - 1];
  if (!latest || latest.status !== "active") throw new ActionError("The current term must be paid before it can be renewed.");
  const price = state.settings.agreements.pricePerSystemCents;
  const termId = ctx.id("term");
  const inv = createInvoiceRecord(state, { kind: "agreement", customerId: agreement.customerId, propertyId: agreement.propertyId, agreementTermId: termId, lineItems: agreementLines(state, agreement.systemIds, price, ctx) }, ctx);
  const term: AgreementTerm = { id: termId, agreementId: agreement.id, termNumber: latest.termNumber + 1, systemIds: agreement.systemIds, pricePerSystemCents: price, priceCents: agreementPrice(agreement.systemIds.length, price), invoiceId: inv.invoice.id, status: "awaiting-payment", renewsTermId: latest.id, createdAt: ctx.now };
  let next: AppState = { ...inv.state, invoices: inv.state.invoices.map((i) => (i.id === inv.invoice.id ? { ...i, taxRatePct: 0 } : i)), terms: [...inv.state.terms, term] };
  next = withActivity(next, ctx, `started renewal of agreement ${agreement.number} (term ${term.termNumber}, ${fmtMoney(term.priceCents)}, awaiting payment)`, { agreementId: agreement.id, customerId: agreement.customerId, invoiceId: inv.invoice.id });
  return { state: next, result: { termId, invoiceId: inv.invoice.id, existing: false } };
}

/** Update which systems are covered — only while the first term is still awaiting payment. */
export function updateAgreementSystems(state: AppState, input: { agreementId: ID; systemIds: ID[] }, ctx: Ctx) {
  requireCap(state, "manage-agreements");
  const agreement = byId(state.agreements, input.agreementId);
  if (!agreement) throw new ActionError("Agreement not found.");
  const terms = state.terms.filter((t) => t.agreementId === agreement.id);
  const unpaid = terms.find((t) => t.status === "awaiting-payment");
  if (!unpaid || terms.length > 1) throw new ActionError("Covered systems can only change before the first payment. Change them at renewal instead.");
  const inv = byId(state.invoices, unpaid.invoiceId)!;
  if (state.payments.some((p) => !p.voided && p.target.kind === "invoice" && p.target.invoiceId === inv.id)) throw new ActionError("A payment was already recorded. Void it first to change the covered systems.");
  const ids = [...new Set(input.systemIds)];
  if (ids.length === 0) throw new ActionError("Select at least one system.");
  const price = unpaid.pricePerSystemCents;
  return {
    ...state,
    agreements: replace(state.agreements, agreement.id, { systemIds: ids }),
    terms: replace(state.terms, unpaid.id, { systemIds: ids, priceCents: agreementPrice(ids.length, price) }),
    invoices: replace(state.invoices, inv.id, { lineItems: agreementLines(state, ids, price, ctx) }),
  };
}
