// Access rules and the data each audience may see.
//
// In the demo these run in the browser to *demonstrate* the rules (the role switcher is not
// authentication). In production the same projections run on the server, which is the only
// place access is actually enforced — including photo files and portal links.

import type { AppState } from "./state";
import { byId } from "./state";
import type { ID, Instant, LocalDate, Session, StaffUser } from "./types";
import { approvedVersion, currentVersion, isQuoteExpired, summarizeInvoice, computeTotals, depositRequired, depositPaidForJob } from "./billing";
import { localDateOf } from "./time";
import { agreementStatus } from "./agreements";

export type Capability =
  | "view-prices"
  | "manage-billing"
  | "record-payments"
  | "manage-schedule"
  | "manage-customers"
  | "view-all-customers"
  | "manage-quotes"
  | "manage-agreements"
  | "record-approval"
  | "share-photos"
  | "view-messages"
  | "view-all-time"
  | "edit-time"
  | "view-locations"
  | "manage-settings"
  | "view-crew-jobs"
  | "view-site-info"
  | "add-materials"
  | "upload-photos"
  | "work-jobs"
  | "clock"
  | "view-own-time";

const FIELD_CAPS: Capability[] = ["view-crew-jobs", "view-site-info", "add-materials", "upload-photos", "work-jobs", "clock", "view-own-time"];

const OWNER_CAPS: Capability[] = [
  ...FIELD_CAPS,
  "view-prices",
  "manage-billing",
  "record-payments",
  "manage-schedule",
  "manage-customers",
  "view-all-customers",
  "manage-quotes",
  "manage-agreements",
  "record-approval",
  "share-photos",
  "view-messages",
  "view-all-time",
  "edit-time",
  "view-locations",
  "manage-settings",
];

export function capabilitiesFor(user: StaffUser): Set<Capability> {
  return new Set(user.role === "owner" ? OWNER_CAPS : FIELD_CAPS);
}

export function can(user: StaffUser | undefined, cap: Capability): boolean {
  if (!user) return false;
  if (cap === "clock" || cap === "work-jobs") return user.fieldWorker || user.role === "owner";
  return capabilitiesFor(user).has(cap);
}

export class AccessError extends Error {}

export function staffUser(state: AppState, session: Session = state.session): StaffUser | undefined {
  return session.kind === "staff" ? byId(state.users, session.userId) : undefined;
}

export function requireCap(state: AppState, cap: Capability): StaffUser {
  const user = staffUser(state);
  if (!user || !can(user, cap)) throw new AccessError("You don't have access to do that.");
  return user;
}

/** Owners see everyone's time; field workers see only their own. */
export function shiftsVisibleTo(state: AppState, user: StaffUser) {
  return can(user, "view-all-time") ? state.shifts : state.shifts.filter((s) => s.userId === user.id);
}

export function jobTimeVisibleTo(state: AppState, user: StaffUser) {
  return can(user, "view-all-time") ? state.jobTime : state.jobTime.filter((e) => e.userId === user.id);
}

// ---------------------------------------------------------------------------
// Field (Jordan) projection: crew jobs with site info, no prices or billing.
// ---------------------------------------------------------------------------
export interface FieldJobView {
  id: ID;
  number: number;
  kind: string;
  title: string;
  description: string;
  status: string;
  teamNote?: string;
  customer: { id: ID; name: string; phone: string };
  property: { id: ID; label: string; address: AppState["properties"][number]["address"]; geo: { lat: number; lng: number }; siteContact: { name: string; phone: string }; team: AppState["properties"][number]["team"] };
  systems: { id: ID; name: string; type: string; brand: string; model: string; serial: string }[];
  visits: { id: ID; start?: string; durationMin: number; status: string }[];
  materials: { id: ID; name: string; unit: string; quantity: number }[];
  approvalRecorded?: { approvedByName: string; recordedAt: Instant };
  depositBlocked: boolean;
}

/** Jobs on the shared crew schedule (no per-job worker assignment needed). */
export function crewJobIds(state: AppState): ID[] {
  const ids = new Set<ID>();
  for (const v of state.visits) if (v.status === "scheduled" || v.status === "completed") ids.add(v.jobId);
  for (const j of state.jobs) if (j.status === "in-progress") ids.add(j.id);
  return [...ids];
}

export function fieldJobView(state: AppState, jobId: ID): FieldJobView | undefined {
  const job = byId(state.jobs, jobId);
  if (!job || !crewJobIds(state).includes(job.id)) return undefined;
  const customer = byId(state.customers, job.customerId)!;
  const property = byId(state.properties, job.propertyId)!;
  let depositBlocked = false;
  if (job.kind === "installation" && job.quoteId) {
    const q = byId(state.quotes, job.quoteId);
    const appr = q && approvedVersion(q);
    if (!appr) depositBlocked = true;
    else {
      const need = depositRequired(appr.deposit, appr.approvedTotalCents ?? computeTotals(appr.lineItems, appr.taxRatePct).totalCents);
      depositBlocked = depositPaidForJob(job.id, state.payments) < need;
    }
  }
  return {
    id: job.id,
    number: job.number,
    kind: job.kind,
    title: job.title,
    description: job.description,
    status: job.status,
    teamNote: job.teamNote,
    customer: { id: customer.id, name: customer.name, phone: customer.billing.phone },
    property: { id: property.id, label: property.label, address: property.address, geo: property.geo, siteContact: property.siteContact, team: property.team },
    systems: state.systems
      .filter((s) => job.systemIds.includes(s.id))
      .map((s) => ({ id: s.id, name: s.name, type: s.type, brand: s.brand, model: s.model, serial: s.serial })),
    visits: state.visits.filter((v) => v.jobId === job.id).map((v) => ({ id: v.id, start: v.start, durationMin: v.durationMin, status: v.status })),
    materials: job.materials.map((m) => ({ id: m.id, name: m.name, unit: m.unit, quantity: m.quantity })),
    approvalRecorded: job.approval ? { approvedByName: job.approval.approvedByName, recordedAt: job.approval.recordedAt } : undefined,
    depositBlocked,
  };
}

// ---------------------------------------------------------------------------
// Customer portal projection: only this customer's customer-safe records.
// ---------------------------------------------------------------------------
export function customerByToken(state: AppState, token: string) {
  return state.customers.find((c) => c.portalToken === token);
}

export function portalView(state: AppState, customerId: ID, now: Instant) {
  const today: LocalDate = localDateOf(now);
  const customer = byId(state.customers, customerId);
  if (!customer) return undefined;
  const properties = state.properties.filter((p) => p.customerId === customerId);
  const propertyIds = new Set(properties.map((p) => p.id));
  const jobs = state.jobs.filter((j) => j.customerId === customerId && propertyIds.has(j.propertyId));
  const jobIds = new Set(jobs.map((j) => j.id));

  const invoices = state.invoices
    .filter((i) => i.customerId === customerId && i.status === "sent")
    .map((i) => {
      const s = summarizeInvoice(i, state.payments, today, state.settings.invoices.overdueAfterDays);
      return {
        id: i.id,
        number: i.number,
        kind: i.kind,
        propertyId: i.propertyId,
        jobId: i.jobId,
        issuedOn: i.issuedOn,
        dueOn: i.dueOn,
        note: i.note,
        taxRatePct: i.taxRatePct,
        lineItems: i.lineItems.map((l) => ({ id: l.id, description: l.description, unit: l.unit, quantity: l.quantity, unitPriceCents: l.unitPriceCents, billable: l.billable, taxable: l.taxable })),
        subtotalCents: s.subtotalCents,
        taxCents: s.taxCents,
        totalCents: s.totalCents,
        paidCents: s.paidCents,
        depositCreditCents: s.depositCreditCents,
        balanceCents: s.balanceCents,
        status: s.status,
        payments: s.payments.map((p) => ({ id: p.id, amountCents: p.amountCents, method: p.method, receivedOn: p.receivedOn, kind: p.target.kind, checkNumber: p.checkNumber })),
        photoIds: state.photos.filter((ph) => ph.onInvoice && ph.jobId && ph.jobId === i.jobId).map((ph) => ph.id),
      };
    });

  const quotes = state.quotes
    .filter((q) => q.customerId === customerId)
    .map((q) => {
      // Customers see the version they were sent/approved, never an unsent draft.
      const visible = [...q.versions].reverse().find((v) => v.status !== "draft" && v.status !== "superseded") ?? approvedVersion(q);
      if (!visible) return null;
      const totals = computeTotals(visible.lineItems, visible.taxRatePct);
      const cur = currentVersion(q);
      return {
        id: q.id,
        number: q.number,
        title: q.title,
        propertyId: q.propertyId,
        jobId: q.jobId,
        version: visible.version,
        status: visible.status === "sent" && isQuoteExpired(visible, today) ? "expired" : visible.status,
        issuedOn: visible.issuedOn,
        expiresOn: visible.expiresOn,
        approvedAt: visible.approvedAt,
        approvedByName: visible.approvedByName,
        notes: visible.notes,
        lineItems: visible.lineItems.map((l) => ({ id: l.id, description: l.description, unit: l.unit, quantity: l.quantity, unitPriceCents: l.unitPriceCents, billable: l.billable })),
        taxRatePct: visible.taxRatePct,
        ...totals,
        deposit: visible.deposit,
        depositCents: depositRequired(visible.deposit, visible.approvedTotalCents ?? totals.totalCents),
        depositPaidCents: depositPaidForJob(q.jobId, state.payments),
        revisionPending: cur.version !== visible.version && cur.status === "draft",
      };
    })
    .filter((q): q is NonNullable<typeof q> => q !== null);

  const visits = state.visits
    .filter((v) => jobIds.has(v.jobId) && (v.status === "scheduled" || v.status === "completed" || v.status === "needs-scheduling"))
    .map((v) => {
      const job = jobs.find((j) => j.id === v.jobId)!;
      return { id: v.id, jobId: v.jobId, propertyId: job.propertyId, kind: job.kind, title: job.title, start: v.start, durationMin: v.durationMin, status: v.status, notices: v.notices.map((n) => ({ at: n.at, text: n.text })) };
    });

  const agreements = state.agreements
    .filter((a) => a.customerId === customerId)
    .map((a) => {
      const terms = state.terms.filter((t) => t.agreementId === a.id);
      return {
        id: a.id,
        number: a.number,
        propertyId: a.propertyId,
        systemIds: a.systemIds,
        status: agreementStatus(terms, today, state.settings.agreements.renewalReminderDays, !!a.canceledAt),
        terms: terms.map((t) => ({ id: t.id, termNumber: t.termNumber, priceCents: t.priceCents, status: t.status, startDate: t.startDate, endDate: t.endDate, invoiceId: t.invoiceId })),
      };
    });

  return {
    customer: { id: customer.id, name: customer.name, kind: customer.kind, billing: customer.billing, notify: customer.notify },
    properties: properties.map((p) => ({ id: p.id, label: p.label, address: p.address, siteContact: p.siteContact })),
    systems: state.systems
      .filter((s) => propertyIds.has(s.propertyId) && !s.retired)
      .map((s) => ({ id: s.id, propertyId: s.propertyId, name: s.name, type: s.type, brand: s.brand, model: s.model, serial: s.serial, installDate: s.installDate, warrantyStart: s.warrantyStart, warrantyEnd: s.warrantyEnd })),
    serviceHistory: jobs
      .filter((j) => j.status === "completed")
      .map((j) => ({ id: j.id, kind: j.kind, title: j.title, description: j.description, propertyId: j.propertyId, completedAt: j.completedAt, systemIds: j.systemIds })),
    visits,
    quotes,
    invoices,
    agreements,
    photos: state.photos
      .filter((p) => p.customerId === customerId && propertyIds.has(p.propertyId) && (p.shared || p.onInvoice))
      .map((p) => ({ id: p.id, propertyId: p.propertyId, jobId: p.jobId, caption: p.caption, stage: p.stage, uploadedAt: p.uploadedAt, sample: p.sample, width: p.width, height: p.height })),
    conversations: state.conversations
      .filter((c) => c.customerId === customerId)
      .map((c) => ({
        id: c.id,
        subject: c.subject,
        propertyId: c.propertyId,
        jobId: c.jobId,
        lastMessageAt: c.lastMessageAt,
        unread: state.messages.some((m) => m.conversationId === c.id && m.author.kind === "staff" && m.at > (c.readAt.customer ?? "")),
        messages: state.messages
          .filter((m) => m.conversationId === c.id)
          .map((m) => ({ id: m.id, at: m.at, body: m.body, fromCustomer: m.author.kind === "customer", authorName: m.author.kind === "staff" ? byId(state.users, m.author.userId)?.name.split(" ")[0] ?? "Hoffman HVAC" : customer.name })),
      })),
  };
}

export type PortalView = NonNullable<ReturnType<typeof portalView>>;
