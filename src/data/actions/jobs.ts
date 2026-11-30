// Field work on a job: onsite approval, materials, photos, start and completion.

import type { AppState } from "../../domain/state";
import { byId } from "../../domain/state";
import type { ID, Job, JobMaterial, Photo, PhotoStage } from "../../domain/types";
import { can, requireCap, staffUser } from "../../domain/permissions";
import { approvedVersion, computeTotals, depositPaidForJob, depositRequired } from "../../domain/billing";
import { openShiftFor, startJobTimer, TimeRuleError } from "../../domain/timeclock";
import { fmtMoney } from "../../domain/money";
import { ActionError, replace, withActivity, type Ctx } from "./common";
import { ensureDraftInvoice, syncDraftInvoice } from "./billing";

function getJob(state: AppState, jobId: ID): Job {
  const job = byId(state.jobs, jobId);
  if (!job) throw new ActionError("Job not found.");
  return job;
}

/** Jacob records that the customer approved the price onsite. No signature. Creates the draft invoice. */
export function recordOnsiteApproval(state: AppState, input: { jobId: ID; approvedByName: string; amountCents: number; workDescription: string }, ctx: Ctx) {
  const user = requireCap(state, "record-approval");
  const job = getJob(state, input.jobId);
  if (job.kind !== "repair") throw new ActionError("Onsite approval is for repairs and service calls. Installations use a quote.");
  if (!input.approvedByName.trim()) throw new ActionError("Who approved it? Enter the customer's name.");
  if (!input.workDescription.trim()) throw new ActionError("Describe the approved work.");
  if (!Number.isInteger(input.amountCents) || input.amountCents <= 0) throw new ActionError("Enter the approved price.");
  if (job.invoiceId && byId(state.invoices, job.invoiceId)?.status !== "draft") throw new ActionError("The invoice was already sent.");
  const approval = { approvedByName: input.approvedByName.trim(), amountCents: input.amountCents, workDescription: input.workDescription.trim(), recordedBy: user.id, recordedAt: ctx.now };
  let next: AppState = { ...state, jobs: replace(state.jobs, job.id, { approval }) };
  if (job.invoiceId) {
    // Replace the previous approval line in the draft, keep everything else.
    const inv = byId(next.invoices, job.invoiceId)!;
    const lines = inv.lineItems.filter((l) => l.source !== "approval");
    next = {
      ...next,
      invoices: replace(next.invoices, inv.id, {
        lineItems: [{ id: ctx.id("li"), description: `Repair: ${approval.workDescription}`, unit: "job", quantity: 1, unitPriceCents: approval.amountCents, taxable: false, billable: true, source: "approval" }, ...lines],
      }),
    };
  } else {
    next = ensureDraftInvoice(next, job.id, ctx).state;
  }
  next = withActivity(next, ctx, `recorded “Customer approved onsite” by ${approval.approvedByName} for ${fmtMoney(approval.amountCents)} on job #${job.number}`, { jobId: job.id, customerId: job.customerId });
  return next;
}

export function addMaterial(state: AppState, input: { jobId: ID; catalogItemId: ID; quantity: number }, ctx: Ctx) {
  const user = requireCap(state, "add-materials");
  const job = getJob(state, input.jobId);
  if (job.status === "canceled") throw new ActionError("This job is canceled.");
  const item = byId(state.catalog, input.catalogItemId);
  if (!item || item.archived) throw new ActionError("Pick an item from the list.");
  if (!(input.quantity > 0)) throw new ActionError("Quantity must be more than 0.");
  const existing = job.materials.find((m) => m.catalogItemId === item.id);
  const materials: JobMaterial[] = existing
    ? job.materials.map((m) => (m.id === existing.id ? { ...m, quantity: Math.round((m.quantity + input.quantity) * 100) / 100 } : m))
    : [...job.materials, { id: ctx.id("mat"), catalogItemId: item.id, name: item.name, unit: item.unit, quantity: input.quantity, unitPriceCents: item.priceCents, taxable: item.taxable, addedBy: user.id, addedAt: ctx.now }];
  let next: AppState = { ...state, jobs: replace(state.jobs, job.id, { materials }) };
  next = syncDraftInvoice(next, job.id, ctx);
  return next;
}

export function setMaterialQuantity(state: AppState, input: { jobId: ID; materialId: ID; quantity: number }, ctx: Ctx) {
  requireCap(state, "add-materials");
  const job = getJob(state, input.jobId);
  if (!(input.quantity > 0)) throw new ActionError("Quantity must be more than 0. Remove the item instead.");
  let next: AppState = { ...state, jobs: replace(state.jobs, job.id, { materials: job.materials.map((m) => (m.id === input.materialId ? { ...m, quantity: input.quantity } : m)) }) };
  next = syncDraftInvoice(next, job.id, ctx);
  return next;
}

export function removeMaterial(state: AppState, input: { jobId: ID; materialId: ID }, ctx: Ctx) {
  requireCap(state, "add-materials");
  const job = getJob(state, input.jobId);
  let next: AppState = { ...state, jobs: replace(state.jobs, job.id, { materials: job.materials.filter((m) => m.id !== input.materialId) }) };
  next = syncDraftInvoice(next, job.id, ctx);
  return next;
}

export function setJobTeamNote(state: AppState, input: { jobId: ID; teamNote: string }) {
  requireCap(state, "manage-schedule");
  return { ...state, jobs: replace(state.jobs, input.jobId, { teamNote: input.teamNote.trim() || undefined }) };
}

export function updateJobDetails(state: AppState, input: { jobId: ID; title?: string; description?: string; systemIds?: ID[] }) {
  requireCap(state, "manage-schedule");
  const job = getJob(state, input.jobId);
  if (input.systemIds && input.systemIds.some((id) => byId(state.systems, id)?.propertyId !== job.propertyId)) throw new ActionError("Equipment must be at this job's property.");
  return { ...state, jobs: replace(state.jobs, job.id, { title: input.title?.trim() || job.title, description: input.description?.trim() ?? job.description, systemIds: input.systemIds ?? job.systemIds }) };
}

/** Installation requirement: the approved quote's deposit must be confirmed paid before work starts. */
export function depositStatus(state: AppState, job: Job): { required: number; paid: number; approved: boolean } {
  if (job.kind !== "installation" || !job.quoteId) return { required: 0, paid: 0, approved: true };
  const q = byId(state.quotes, job.quoteId);
  const appr = q && approvedVersion(q);
  if (!appr) return { required: 0, paid: 0, approved: false };
  const required = depositRequired(appr.deposit, appr.approvedTotalCents ?? computeTotals(appr.lineItems, appr.taxRatePct).totalCents);
  return { required, paid: depositPaidForJob(job.id, state.payments), approved: true };
}

export function startJob(state: AppState, input: { jobId: ID }, ctx: Ctx) {
  const user = requireCap(state, "work-jobs");
  const job = getJob(state, input.jobId);
  if (job.status !== "open") throw new ActionError(job.status === "in-progress" ? "This job is already in progress." : "This job is closed.");
  if (job.kind === "installation") {
    if (!job.quoteId) throw new ActionError("Installations need an approved quote before work starts.");
    const d = depositStatus(state, job);
    if (!d.approved) throw new ActionError("The customer hasn't approved the quote yet.");
    if (d.paid < d.required) throw new ActionError(`Deposit pending: ${fmtMoney(d.paid)} of ${fmtMoney(d.required)} received. The installation can't start until the deposit is confirmed paid.`);
  }
  let next: AppState = { ...state, jobs: replace(state.jobs, job.id, { status: "in-progress", startedAt: ctx.now, startedBy: user.id }) };
  // If the person is clocked in, their job time starts too (manual association).
  if (user.fieldWorker && openShiftFor(next.shifts, user.id)) {
    try {
      next = { ...next, jobTime: startJobTimer(next.shifts, next.jobTime, { userId: user.id, jobId: job.id, at: ctx.now, source: "manual", id: ctx.id("jt") }) };
    } catch (e) {
      if (!(e instanceof TimeRuleError)) throw e;
    }
  }
  return withActivity(next, ctx, `started job #${job.number}`, { jobId: job.id, customerId: job.customerId });
}

/** Completion sends the job to Ready to invoice. It never emails an invoice by itself. */
export function completeJob(state: AppState, input: { jobId: ID; note?: string }, ctx: Ctx) {
  const user = requireCap(state, "work-jobs");
  const job = getJob(state, input.jobId);
  if (job.status === "completed" || job.status === "canceled") throw new ActionError("This job is already closed.");
  if (job.kind === "installation") {
    const d = depositStatus(state, job);
    if (!d.approved || d.paid < d.required) throw new ActionError("This installation can't be completed before its deposit is paid and work has started.");
  }
  const coveredOnly = !!job.agreement && job.materials.length === 0;
  let next: AppState = {
    ...state,
    jobs: replace(state.jobs, job.id, { status: "completed", completedAt: ctx.now, completedBy: user.id, completionNote: input.note?.trim() || undefined, startedAt: job.startedAt ?? ctx.now, billing: coveredOnly ? "covered" : "ready" }),
    visits: state.visits.map((v) => (v.jobId === job.id && v.status === "scheduled" ? { ...v, status: "completed" as const, history: [...v.history, { at: ctx.now, by: user.id, text: "Completed" }] } : v)),
    // Job timers on this job stop; nobody is clocked out.
    jobTime: state.jobTime.map((e) => (e.jobId === job.id && !e.endAt ? { ...e, endAt: ctx.now } : e)),
  };
  if (!coveredOnly) next = ensureDraftInvoice(next, job.id, ctx).state;
  return withActivity(next, ctx, `completed job #${job.number}${coveredOnly ? " (covered by agreement)" : " → Ready to invoice"}`, { jobId: job.id, customerId: job.customerId });
}

export function reopenJob(state: AppState, input: { jobId: ID }, ctx: Ctx) {
  requireCap(state, "manage-billing");
  const job = getJob(state, input.jobId);
  if (job.status !== "completed") throw new ActionError("Only completed jobs can be reopened.");
  if (job.billing === "invoiced") throw new ActionError("The invoice was already sent.");
  return withActivity({ ...state, jobs: replace(state.jobs, job.id, { status: "in-progress", billing: "not-ready" }) }, ctx, `reopened job #${job.number}`, { jobId: job.id });
}

// ---------------------------------------------------------------------------
// Photos (metadata; the image itself lives in the browser photo store)
// ---------------------------------------------------------------------------
export function addPhoto(state: AppState, input: { id: ID; propertyId: ID; jobId?: ID; systemId?: ID; caption: string; stage: PhotoStage; width: number; height: number; bytes: number }, ctx: Ctx) {
  const user = requireCap(state, "upload-photos");
  const property = byId(state.properties, input.propertyId);
  if (!property) throw new ActionError("Property not found.");
  if (input.jobId && byId(state.jobs, input.jobId)?.propertyId !== property.id) throw new ActionError("Photo must belong to this job's property.");
  const photo: Photo = { id: input.id, customerId: property.customerId, propertyId: property.id, jobId: input.jobId, systemId: input.systemId, caption: input.caption.trim(), stage: input.stage, shared: false, onInvoice: false, uploadedBy: user.id, uploadedAt: ctx.now, width: input.width, height: input.height, bytes: input.bytes };
  return { ...state, photos: [...state.photos, photo] };
}

export function updatePhoto(state: AppState, input: { photoId: ID; caption?: string; stage?: PhotoStage }) {
  requireCap(state, "upload-photos");
  return { ...state, photos: replace(state.photos, input.photoId, { ...(input.caption !== undefined ? { caption: input.caption } : {}), ...(input.stage ? { stage: input.stage } : {}) }) };
}

/** Owners decide what the customer sees. Photos are internal by default. */
export function setPhotoVisibility(state: AppState, input: { photoId: ID; shared?: boolean; onInvoice?: boolean }) {
  requireCap(state, "share-photos");
  return { ...state, photos: replace(state.photos, input.photoId, { ...(input.shared !== undefined ? { shared: input.shared } : {}), ...(input.onInvoice !== undefined ? { onInvoice: input.onInvoice } : {}) }) };
}

export function deletePhoto(state: AppState, input: { photoId: ID }) {
  const user = staffUser(state);
  const photo = byId(state.photos, input.photoId);
  if (!user || !photo) throw new ActionError("Photo not found.");
  if (!can(user, "share-photos") && photo.uploadedBy !== user.id) throw new ActionError("Only an owner or the person who uploaded it can delete this photo.");
  return { ...state, photos: state.photos.filter((p) => p.id !== photo.id) };
}
